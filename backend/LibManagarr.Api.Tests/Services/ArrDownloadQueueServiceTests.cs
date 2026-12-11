using System.Net;
using System.Text.Json;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging.Abstractions;

namespace LibManagarr.Api.Tests.Services;

public sealed class ArrDownloadQueueServiceTests : IDisposable
{
    private readonly TestStorageEnvironment environment = new();
    private readonly FakeTimeProvider clock = new(DateTimeOffset.Parse("2026-12-11T12:00:00Z"));
    private readonly SettingsStub settings = new();
    private readonly SymlinkChangeHub changes = new();

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task OnlyOpenCorrelatedDownloadsTriggerRequestsAndChecksStopAfterTheyDisappear(ArrApplicationKind kind)
    {
        var downloads = Downloads();
        int calls = 0;
        bool queued = true;
        using HttpClient http = new(new Handler(_ =>
        {
            calls++;
            return Json(queued ? """{"totalRecords":1,"records":[{"downloadId":"job"}]}""" : """{"totalRecords":0,"records":[]}""");
        }));
        ArrDownloadQueueService service = new(settings, downloads, new(http), NullLogger<ArrDownloadQueueService>.Instance);
        await service.CheckAsync(default);
        Assert.Equal(0, calls);
        await Send(downloads, kind, "Grab", "job");
        await service.CheckAsync(default);
        Assert.Equal(1, calls);
        clock.Advance(TimeSpan.FromMinutes(2));
        queued = false;
        await service.CheckAsync(default);
        Assert.Equal("loading", (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        Assert.Empty(await downloads.GetAsync(kind, "instance", settings.Value, default));
        Assert.Empty(await downloads.GetActiveKeysAsync(kind, "instance", default));
        await service.CheckAsync(default);
        Assert.Equal(3, calls);
        // A new attempt starts checking again; imports stop checking without waiting for the timer.
        await Send(downloads, kind, "Grab", "new");
        await service.CheckAsync(default);
        Assert.Equal(4, calls);
        await Send(downloads, kind, "Download", "new");
        await service.CheckAsync(default);
        Assert.Equal(4, calls);
    }

    [Fact]
    public async Task HttpAndPayloadFailuresRetainActivityAndDoNotPreventCheckingAnotherInstance()
    {
        var downloads = Downloads();
        await Send(downloads, ArrApplicationKind.Sonarr, "Grab", "job");
        await Send(downloads, ArrApplicationKind.Radarr, "Grab", "job");
        int radarrCalls = 0;
        bool malformed = false;
        using HttpClient http = new(new Handler(request =>
        {
            if (request.RequestUri!.Host == "sonarr.invalid")
                return malformed ? Json("{}") : new(HttpStatusCode.ServiceUnavailable);
            radarrCalls++;
            return Json("""{"totalRecords":1,"records":[{"downloadId":"job"}]}""");
        }));
        ArrDownloadQueueService service = new(settings, downloads, new(http), NullLogger<ArrDownloadQueueService>.Instance);
        clock.Advance(TimeSpan.FromMinutes(2));
        await service.CheckAsync(default);
        malformed = true;
        clock.Advance(TimeSpan.FromMinutes(1));
        await service.CheckAsync(default);
        Assert.Equal(2, radarrCalls);
        Assert.Equal("loading", (await downloads.GetAsync(ArrApplicationKind.Sonarr, "instance", settings.Value, default))[1].State);
        Assert.Equal("loading", (await downloads.GetAsync(ArrApplicationKind.Radarr, "instance", settings.Value, default))[1].State);
    }

    private ArrDownloadService Downloads()
    {
        settings.Value.SonarrInstances = [new() { Id = "instance", BaseUrl = "http://sonarr.invalid" }];
        settings.Value.RadarrInstances = [new() { Id = "instance", BaseUrl = "http://radarr.invalid" }];
        settings.Value.RadarrSnapshots = [new() { InstanceId = "instance", Movies = [new() { MovieId = 1 }] }];
        settings.Value.SonarrSnapshots = [new() { InstanceId = "instance", Series = [new() { SeriesId = 1,
            Seasons = [new() { Episodes = [new() { EpisodeId = 10 }] }] }] }];
        return new(new SqliteDownloadStore(new(environment, null), new(clock)), settings, changes, clock);
    }

    private static Task Send(ArrDownloadService downloads, ArrApplicationKind kind, string type, string job) =>
        downloads.ObserveAsync(kind, "instance", JsonSerializer.SerializeToElement(new
        { eventType = type, movie = new { id = 1 }, series = new { id = 1 }, episodes = new[] { new { id = 10 } }, downloadId = job }), default);

    private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body) };
    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => Task.FromResult(respond(request));
    }
    private sealed class SettingsStub : ISettingsService
    {
        public AppSettings Value { get; set; } = new();
        public Task<AppSettings> GetAsync(CancellationToken cancellationToken) => Task.FromResult(Value);
        public Task<AppSettings> SaveAsync(AppSettings value, CancellationToken cancellationToken) { Value = value; return Task.FromResult(value); }
    }
    public void Dispose() { SqliteConnection.ClearAllPools(); environment.Dispose(); }
}
