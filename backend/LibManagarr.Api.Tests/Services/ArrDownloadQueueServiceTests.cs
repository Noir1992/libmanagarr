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
    private readonly QueueSnapshotCache queue;

    public ArrDownloadQueueServiceTests()
    {
        queue = new(clock);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task PollsInstancesToDiscoverPendingReleasesAndSettlesDisappearedDownloads(ArrApplicationKind kind)
    {
        var downloads = Downloads();
        int calls = 0;
        bool queued = true;
        using HttpClient http = new(new Handler(_ =>
        {
            calls++;
            return Json(queued ? """{"totalRecords":1,"records":[{"id":1,"downloadId":"job"}]}""" : """{"totalRecords":0,"records":[]}""");
        }));
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance);
        await service.CheckAsync(default);
        Assert.Equal(2, calls);
        await Send(downloads, kind, "Grab", "job");
        await service.CheckAsync(default);
        Assert.Equal(4, calls);
        clock.Advance(TimeSpan.FromMinutes(2));
        queued = false;
        await service.CheckAsync(default);
        Assert.Equal("loading", (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        Assert.Empty(await downloads.GetAsync(kind, "instance", settings.Value, default));
        Assert.Empty(await downloads.GetActiveKeysAsync(kind, "instance", default));
        await service.CheckAsync(default);
        Assert.Equal(10, calls);
        // Queue polling continues after imports to discover new delayed releases.
        await Send(downloads, kind, "Grab", "new");
        await service.CheckAsync(default);
        Assert.Equal(12, calls);
        await Send(downloads, kind, "Download", "new");
        await service.CheckAsync(default);
        Assert.Equal(14, calls);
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
            return Json("""{"totalRecords":1,"records":[{"id":1,"downloadId":"job"}]}""");
        }));
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance);
        clock.Advance(TimeSpan.FromMinutes(2));
        await service.CheckAsync(default);
        malformed = true;
        clock.Advance(TimeSpan.FromMinutes(1));
        await service.CheckAsync(default);
        Assert.Equal(2, radarrCalls);
        Assert.Equal("loading", (await downloads.GetAsync(ArrApplicationKind.Sonarr, "instance", settings.Value, default))[1].State);
        Assert.Equal("loading", (await downloads.GetAsync(ArrApplicationKind.Radarr, "instance", settings.Value, default))[1].State);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task QueueStatusTracksWaitingAndActiveTransfersWithoutOverwritingManualInterventionOrImports(ArrApplicationKind kind)
    {
        var downloads = Downloads();
        string status = "queued";
        using HttpClient http = new(new Handler(_ => Json(JsonSerializer.Serialize(new
        { totalRecords = 1, records = new[] { new { id = 1, downloadId = "JOB", status, trackedDownloadState = "downloading" } } }))));
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance);
        await Send(downloads, kind, "Grab", "job");
        using var subscription = changes.Subscribe();
        Assert.True(subscription.Reader.TryRead(out _));
        foreach (var (queueStatus, expected) in new[]
        {
            ("queued", "queued"), ("downloading", "loading"), ("paused", "queued"),
            ("delay", "queued"), ("downloading", "loading"), ("unknown", "loading")
        })
        {
            status = queueStatus;
            clock.Advance(TimeSpan.FromSeconds(30));
            await service.CheckAsync(default);
            Assert.Equal(expected, (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
            if (queueStatus == "queued") Assert.True(subscription.Reader.TryRead(out _));
        }
        await Send(downloads, kind, "ManualInteractionRequired", "job");
        status = "queued";
        await service.CheckAsync(default);
        Assert.Equal("manualIntervention", (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
        await Send(downloads, kind, "Download", "job");
        await service.CheckAsync(default);
        Assert.Equal("completed", (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task DiscoversDelayedReleasesBeforeGrabPublishesDetailChangesAndRemovesOnlyOnSuccessfulSnapshot(ArrApplicationKind kind)
    {
        var downloads = Downloads();
        if (kind == ArrApplicationKind.Sonarr) settings.Value.RadarrInstances.Clear();
        else settings.Value.SonarrInstances.Clear();
        string reason = "Delay profile";
        bool present = true;
        bool fail = false;
        using HttpClient http = new(new Handler(_ => fail ? new(HttpStatusCode.ServiceUnavailable) : Json(present
            ? JsonSerializer.Serialize(new { totalRecords = 1, records = new[] { new
              { id = 42, downloadId = (string?)null, seriesId = 1, movieId = 1, episodeId = 10,
                status = "delay", estimatedCompletionTime = "2026-12-12T20:30:00Z", errorMessage = reason } } })
            : """{"totalRecords":0,"records":[]}""")));
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance);
        using var subscription = changes.Subscribe();
        Assert.True(subscription.Reader.TryRead(out _));
        await service.CheckAsync(default);
        Assert.True(subscription.Reader.TryRead(out _));
        var activity = (await downloads.GetAsync(kind, "instance", settings.Value, default))[1];
        Assert.Equal("queued", activity.State);
        Assert.False(activity.Correlated);
        Assert.Equal("delay", activity.Queue!.Status);
        Assert.Equal(DateTimeOffset.Parse("2026-12-12T20:30:00Z"), activity.Queue.DelayedUntil);
        Assert.Equal([reason], activity.Queue.Messages ?? []);
        if (kind == ArrApplicationKind.Sonarr)
            Assert.Equal("delay", (await downloads.GetEpisodesAsync("instance", settings.Value, default))[(1, 10)].Queue!.Status);
        await service.CheckAsync(default);
        Assert.False(subscription.Reader.TryRead(out _));
        reason = "Waiting for preferred protocol";
        await service.CheckAsync(default);
        Assert.True(subscription.Reader.TryRead(out _));
        Assert.Equal([reason], (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].Queue!.Messages ?? []);
        present = false;
        fail = true;
        await service.CheckAsync(default);
        Assert.Equal("queued", (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
        fail = false;
        await service.CheckAsync(default);
        Assert.Empty(await downloads.GetAsync(kind, "instance", settings.Value, default));
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task CompletedTransferTracksBlockedWaitingAndRunningImportsUntilAnImportWebhookArrives(ArrApplicationKind kind)
    {
        var downloads = Downloads();
        string status = "downloading";
        string trackedState = "downloading";
        string trackedStatus = "ok";
        const string reason = "Not a Custom Format upgrade for existing episode file(s). New: (31000) do not improve on Existing: (31001)";
        using HttpClient http = new(new Handler(_ => Json(JsonSerializer.Serialize(new
        {
            totalRecords = 1, records = new[] { new
            {
                id = 1, downloadId = "JOB", status, trackedDownloadState = trackedState, trackedDownloadStatus = trackedStatus,
                statusMessages = new[] { new { title = "Beyond.the.Boundary.S01E11", messages = new[] { reason } } }
            } }
        }))));
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance);
        await Send(downloads, kind, "Grab", "job");
        await service.CheckAsync(default);
        Assert.Equal("loading", (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
        status = "completed";
        foreach (var (state, warning, expected) in new[]
        {
            ("importPending", "warning", "importBlocked"),
            ("importBlocked", "ok", "importBlocked"),
            ("importPending", "error", "importBlocked"),
            ("importPending", "ok", "importPending"),
            ("importing", "ok", "importing"),
            ("downloading", "ok", "importPending")
        })
        {
            trackedState = state;
            trackedStatus = warning;
            clock.Advance(TimeSpan.FromSeconds(30));
            await service.CheckAsync(default);
            var activity = (await downloads.GetAsync(kind, "instance", settings.Value, default))[1];
            Assert.Equal(expected, activity.State);
            Assert.Contains(reason, activity.Queue!.Messages ?? []);
            Assert.Single(await downloads.GetActiveKeysAsync(kind, "instance", default));
            if (kind == ArrApplicationKind.Sonarr)
                Assert.Equal(expected, (await downloads.GetEpisodesAsync("instance", settings.Value, default))[(1, 10)].State);
        }
        clock.Advance(TimeSpan.FromHours(25));
        Assert.Equal("stale", (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
        await service.CheckAsync(default);
        Assert.Equal("importPending", (await downloads.GetAsync(kind, "instance", settings.Value, default))[1].State);
        await Send(downloads, kind, "Download", "job");
        await service.CheckAsync(default);
        Assert.Empty(await downloads.GetActiveKeysAsync(kind, "instance", default));
        var complete = (await downloads.GetAsync(kind, "instance", settings.Value, default))[1];
        Assert.Equal("completed", complete.State);
        Assert.Null(complete.Queue);
    }

    [Fact]
    public async Task PublishesTheWholeListOnceAndKeepsItAsOutdatedThroughAFailedRead()
    {
        var downloads = Downloads();
        settings.Value.SonarrInstances.Clear();
        var instance = settings.Value.RadarrInstances[0];
        bool fail = false;
        string body = """{"totalRecords":1,"records":[{"id":5,"downloadId":"job","movie":{"title":"Big Buck Bunny","year":2008},"size":2048,"status":"downloading"}]}""";
        using HttpClient http = new(new Handler(_ => fail ? new(HttpStatusCode.ServiceUnavailable) : Json(body)));
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance);
        await service.CheckAsync(default);
        var published = queue.StateFor(ArrApplicationKind.Radarr, instance)!;
        Assert.Equal("Big Buck Bunny", Assert.Single(published.Entries).MediaTitle);
        Assert.Equal(clock.GetUtcNow(), published.FetchedAt);
        Assert.False(published.Stale);
        fail = true;
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        var outdated = queue.StateFor(ArrApplicationKind.Radarr, instance)!;
        Assert.True(outdated.Stale);
        Assert.Null(outdated.Error);
        Assert.Equal(published.FetchedAt, outdated.FetchedAt);
        Assert.Single(outdated.Entries);
        fail = false;
        body = """{"totalRecords":0,"records":[]}""";
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        var emptied = queue.StateFor(ArrApplicationKind.Radarr, instance)!;
        Assert.False(emptied.Stale);
        Assert.Empty(emptied.Entries);
        Assert.Equal(clock.GetUtcNow(), emptied.FetchedAt);
    }

    [Fact]
    public async Task NamesTheFirstFailedReadAndDropsTheRowsOfARepointedOrRemovedInstance()
    {
        var downloads = Downloads();
        settings.Value.SonarrInstances.Clear();
        var instance = settings.Value.RadarrInstances[0];
        bool fail = true;
        using HttpClient http = new(new Handler(_ => fail ? new(HttpStatusCode.ServiceUnavailable)
            : Json("""{"totalRecords":1,"records":[{"id":5,"downloadId":"job","status":"downloading"}]}""")));
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance);
        await service.CheckAsync(default);
        var failed = queue.StateFor(ArrApplicationKind.Radarr, instance)!;
        Assert.Equal("The queue could not be read.", failed.Error);
        Assert.False(failed.Stale);
        Assert.Empty(failed.Entries);
        fail = false;
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        Assert.Single(queue.StateFor(ArrApplicationKind.Radarr, instance)!.Entries);
        instance.BaseUrl = "http://another.invalid";
        Assert.Null(queue.StateFor(ArrApplicationKind.Radarr, instance));
        instance.BaseUrl = "http://radarr.invalid";
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        settings.Value.RadarrInstances.Clear();
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        Assert.Null(queue.StateFor(ArrApplicationKind.Radarr, instance));
    }

    [Fact]
    public async Task ProgressChecksTargetOnlyDownloadingInstancesAndPublishByteChangesUntilPaused()
    {
        var downloads = Downloads();
        var cache = new QueueSnapshotCache(clock, changes);
        List<string> hosts = [];
        string status = "downloading";
        int sizeleft = 75;
        using HttpClient http = new(new Handler(request =>
        {
            string host = request.RequestUri!.Host;
            hosts.Add(host);
            var row = new { id = 1, size = 100, sizeleft, status = host == "sonarr.invalid" ? status : "delay" };
            return Json(JsonSerializer.Serialize(new { totalRecords = 1, records = new[] { row } }));
        }));
        ArrDownloadQueueService service = new(settings, downloads, new(http), cache, NullLogger<ArrDownloadQueueService>.Instance);
        await service.CheckAsync(default);
        Assert.Equal(new ArrInstanceEvent(ArrApplicationKind.Sonarr, "instance"), Assert.Single(cache.DownloadingInstances()));

        using var subscription = changes.Subscribe();
        Assert.True(subscription.Reader.TryRead(out _));
        sizeleft = 25;
        await service.CheckAsync(default, cache.DownloadingInstances(), false);
        Assert.True(subscription.Reader.TryRead(out var update));
        Assert.Equal(["queue"], update.Areas);
        await service.CheckAsync(default, cache.DownloadingInstances(), false);
        Assert.False(subscription.Reader.TryRead(out _));
        status = "paused";
        await service.CheckAsync(default, cache.DownloadingInstances(), false);
        Assert.Empty(cache.DownloadingInstances());
        Assert.Equal(["sonarr.invalid", "radarr.invalid", "sonarr.invalid", "sonarr.invalid", "sonarr.invalid"], hosts);

        status = "downloading";
        await service.CheckAsync(default);
        Assert.Single(cache.DownloadingInstances());
        cache.MarkFailure(ArrApplicationKind.Sonarr, settings.Value.SonarrInstances.Single(), "Timeout");
        Assert.Empty(cache.DownloadingInstances());
    }

    [Fact]
    public async Task WebhooksCoalescePerInstanceAndBypassTheIdleInterval()
    {
        var downloads = Downloads();
        var instance = settings.Value.SonarrInstances.Single();
        instance.WebhookVerifiedAt = clock.GetUtcNow();
        instance.WebhookToken = "test";
        queue.Publish(ArrApplicationKind.Sonarr, instance, [], true);
        List<string> hosts = [];
        using HttpClient http = new(new Handler(request =>
        {
            hosts.Add(request.RequestUri!.Host);
            return Json("""{"totalRecords":0,"records":[]}""");
        }));
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance);
        await service.CheckAsync(default);
        Assert.Equal(["radarr.invalid"], hosts);
        QueueUpdateSignals signals = new();
        signals.Request(ArrApplicationKind.Sonarr, instance.Id);
        signals.Request(ArrApplicationKind.Sonarr, instance.Id);
        var batch = signals.Take();
        Assert.Single(batch);
        signals.Request(ArrApplicationKind.Radarr, instance.Id);
        await service.CheckAsync(default, batch, false);
        Assert.Equal(["radarr.invalid", "sonarr.invalid"], hosts);
        Assert.Equal(ArrApplicationKind.Radarr, Assert.Single(signals.Take()).Kind);
        Assert.False(queue.CanDefer(ArrApplicationKind.Sonarr, instance));
    }

    [Fact]
    public async Task RechecksTheRemoteWebhookAndResumesPollingWhenRemoved()
    {
        var downloads = Downloads();
        settings.Value.SonarrInstances.Clear();
        var instance = settings.Value.RadarrInstances.Single();
        instance.WebhookVerifiedAt = clock.GetUtcNow();
        instance.WebhookToken = ArrWebhookCredentials.CreateToken();
        instance.WebhookCallbackUrl = "http://example.invalid/arr-events/instance";
        string agents = $$"""
            [{"implementation":"Webhook","id":1,"onGrab":true,"onDownload":true,"fields":[
              {"name":"method","value":1},{"name":"url","value":"{{instance.WebhookCallbackUrl}}"},
              {"name":"headers","value":[{"key":"{{ArrWebhookCredentials.HeaderName}}","value":"{{instance.WebhookToken}}"}]}]}]
            """;
        int reads = 0;
        using HttpClient http = new(new Handler(request =>
        {
            if (request.RequestUri!.AbsolutePath.EndsWith("/notification/", StringComparison.Ordinal)) return Json(agents);
            reads++;
            return Json("""{"totalRecords":0,"records":[]}""");
        }));
        ArrWebhookService webhooks = new(settings, new(http), new(), clock, new TestWebhookIssues().Check);
        ArrDownloadQueueService service = new(settings, downloads, new(http), queue, NullLogger<ArrDownloadQueueService>.Instance, webhooks);
        await service.CheckAsync(default);
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        Assert.Equal(1, reads);
        agents = "[]";
        clock.Advance(TimeSpan.FromMinutes(5));
        await service.CheckAsync(default);
        clock.Advance(TimeSpan.FromSeconds(30));
        await service.CheckAsync(default);
        Assert.Equal(3, reads);
    }

    [Fact]
    public void DefersOnlyVerifiedHealthyEmptyQueuesForAtMostFiveMinutes()
    {
        var kind = ArrApplicationKind.Radarr;
        var instance = new ArrInstanceSettings { Id = "one", WebhookToken = "test", WebhookVerifiedAt = clock.GetUtcNow() };
        queue.Publish(kind, instance, []);
        Assert.False(queue.CanDefer(kind, instance));
        queue.Publish(kind, instance, [], true);
        clock.Advance(TimeSpan.FromMinutes(4));
        Assert.True(queue.CanDefer(kind, instance));
        clock.Advance(TimeSpan.FromMinutes(1));
        Assert.False(queue.CanDefer(kind, instance));
        queue.Publish(kind, instance, [], true);
        queue.MarkFailure(kind, instance, "Timeout");
        Assert.False(queue.CanDefer(kind, instance));
        queue.Publish(kind, instance, [], true);
        instance.WebhookVerifiedAt = null;
        Assert.False(queue.CanDefer(kind, instance));
    }

    [Fact]
    public void PushesChangesIncludingCountNeutralDetailsFailuresAndRecovery()
    {
        var cache = new QueueSnapshotCache(clock, changes);
        var kind = ArrApplicationKind.Sonarr;
        var instance = new ArrInstanceSettings { Id = "one" };
        using var subscription = changes.Subscribe();
        Assert.True(subscription.Reader.TryRead(out _));
        void Publish(string reason) => cache.Publish(kind, instance, [new QueueEntry
        {
            QueueId = 1, Languages = ["English"], CustomFormatNames = ["HD"], State = "importProblem",
            Details = new("completed", [reason])
        }]);
        Publish("A");
        Assert.True(subscription.Reader.TryRead(out var first));
        Assert.Equal(["queue"], first.Areas);
        clock.Advance(TimeSpan.FromSeconds(30));
        Publish("A");
        Assert.False(subscription.Reader.TryRead(out _));
        Publish("B");
        Assert.True(subscription.Reader.TryRead(out _));
        cache.MarkFailure(kind, instance, "Timeout");
        Assert.True(subscription.Reader.TryRead(out _));
        cache.MarkFailure(kind, instance, "Timeout");
        Assert.False(subscription.Reader.TryRead(out _));
        Publish("B");
        Assert.True(subscription.Reader.TryRead(out _));
        cache.RetainOnly(new HashSet<ArrInstanceEvent>());
        Assert.True(subscription.Reader.TryRead(out _));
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
