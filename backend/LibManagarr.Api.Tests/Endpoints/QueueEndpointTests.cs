using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace LibManagarr.Api.Tests.Endpoints;

// Uses the "auth-host" collection for the HTTP authentication integration tests.
[Collection("auth-host")]
public sealed class QueueEndpointTests
{
    [Fact]
    public async Task QueueRoute_RequiresAuthentication()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/queue")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/queue/count")).StatusCode);
        await CsrfAsync(client);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/queue/actions/grab", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/queue/actions/preview", new { })).StatusCode);
        var token = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync($"/api/queue/actions/{token}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync($"/api/queue/actions/{token}/episodes/7")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync($"/api/queue/actions/{token}/check", Array.Empty<ImportEdit>())).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync($"/api/queue/actions/{token}/confirm", new QueueConfirmation())).StatusCode);
    }

    [Fact]
    public async Task Actions_RejectInvalidCsrfBeforeHandlingPreviewChecksAndConfirmation()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        await SignInAsync(client);
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", "invalid");
        foreach (var route in new[] { "grab", "preview", $"{Guid.NewGuid()}/check", $"{Guid.NewGuid()}/confirm" })
        {
            var response = await client.PostAsJsonAsync("/api/queue/actions/" + route, new { });
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("verification token", await response.Content.ReadAsStringAsync());
        }
    }

    [Fact]
    public async Task GetQueue_AnswersEveryConfiguredInstanceFromThePublishedStateOnly()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        string radarrId = UuidV7.Create();
        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync((settings) =>
        {
            settings.RadarrInstances.Add(new() { Id = radarrId, Name = "Movies", BaseUrl = "http://radarr.invalid", ApiKey = "secret-key" });
            settings.SonarrInstances.Add(new() { Id = UuidV7.Create(), Name = "Series", BaseUrl = "http://sonarr.invalid", ApiKey = "secret-key" });
        }, default);
        ArrInstanceSettings stored = (await factory.Services.GetRequiredService<ISettingsService>().GetSnapshotAsync(default)).RadarrInstances[0];
        factory.Services.GetRequiredService<QueueSnapshotCache>().Publish(ArrApplicationKind.Radarr, stored, [new QueueEntry
        {
            QueueId = 7,
            ReleaseTitle = "Big.Buck.Bunny.2008",
            MediaTitle = "Big Buck Bunny",
            Year = 2008,
            Languages = ["German"],
            Quality = "WEBDL-1080p",
            CustomFormatScore = 0,
            CustomFormatNames = ["Remux 1080p"],
            Size = 2048,
            State = "downloading",
            Details = new("downloading", TrackedDownloadState: "downloading")
        }]);
        await SignInAsync(client);

        using JsonDocument body = JsonDocument.Parse(await client.GetStringAsync("/api/queue"));
        JsonElement movies = body.RootElement.GetProperty("instances")[0];
        Assert.Equal("Radarr", movies.GetProperty("application").GetString());
        Assert.Equal("Movies", movies.GetProperty("name").GetString());
        var connection = factory.Services.GetRequiredService<QueueSnapshotCache>().StateFor(ArrApplicationKind.Radarr, stored)!.Connection;
        Assert.Equal(connection.Id, movies.GetProperty("connectionId").GetGuid());
        Assert.True(movies.GetProperty("loaded").GetBoolean());
        Assert.False(movies.GetProperty("stale").GetBoolean());
        JsonElement entry = movies.GetProperty("entries")[0];
        Assert.Equal(7, entry.GetProperty("queueId").GetInt32());
        Assert.Equal("Big Buck Bunny", entry.GetProperty("mediaTitle").GetString());
        Assert.Equal(2008, entry.GetProperty("year").GetInt32());
        Assert.Equal(0, entry.GetProperty("customFormatScore").GetInt32());
        Assert.Equal(2048, entry.GetProperty("size").GetInt64());
        Assert.Equal("downloading", entry.GetProperty("details").GetProperty("status").GetString());
        Assert.Equal(factory.FakeTime.GetUtcNow(), movies.GetProperty("fetchedAt").GetDateTimeOffset());
        // The instance nobody read yet is still loading; that is not an error and not an empty queue.
        JsonElement series = body.RootElement.GetProperty("instances")[1];
        Assert.False(series.GetProperty("loaded").GetBoolean());
        Assert.Equal(JsonValueKind.Null, series.GetProperty("connectionId").ValueKind);
        Assert.Equal(JsonValueKind.Null, series.GetProperty("error").ValueKind);
        Assert.Empty(series.GetProperty("entries").EnumerateArray());
        // The browser gets rows only: the api key never leaves the backend.
        Assert.DoesNotContain("secret-key", body.RootElement.GetRawText());
    }

    [Fact]
    public async Task GetQueueCount_CountsThePublishedRowsAndNamesAnInstanceThatWasNotReadYet()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync((settings) =>
        {
            settings.RadarrInstances.Add(new() { Id = UuidV7.Create(), Name = "Movies", BaseUrl = "http://radarr.invalid", ApiKey = "secret-key" });
            settings.SonarrInstances.Add(new() { Id = UuidV7.Create(), Name = "Series", BaseUrl = "http://sonarr.invalid", ApiKey = "secret-key" });
        }, default);
        AppSettings settings = await factory.Services.GetRequiredService<ISettingsService>().GetSnapshotAsync(default);
        QueueSnapshotCache cache = factory.Services.GetRequiredService<QueueSnapshotCache>();
        cache.Publish(ArrApplicationKind.Radarr, settings.RadarrInstances[0], [Entry(7), Entry(8, "importProblem")]);
        await SignInAsync(client);

        using JsonDocument unread = JsonDocument.Parse(await client.GetStringAsync("/api/queue/count"));
        Assert.Equal(2, unread.RootElement.GetProperty("count").GetInt32());
        // The series instance has not been read yet, so these two rows are not the whole queue.
        Assert.True(unread.RootElement.GetProperty("stale").GetBoolean());

        cache.Publish(ArrApplicationKind.Sonarr, settings.SonarrInstances[0],
            [Entry(9, "unknown", "downloadclientunavailable"), Entry(10, "unknown", "downloadClientUnavailable")]);
        using JsonDocument complete = JsonDocument.Parse(await client.GetStringAsync("/api/queue/count"));
        Assert.Equal(4, complete.RootElement.GetProperty("count").GetInt32());
        Assert.Equal(3, complete.RootElement.GetProperty("blockedCount").GetInt32());
        Assert.False(complete.RootElement.GetProperty("stale").GetBoolean());

        cache.MarkFailure(ArrApplicationKind.Sonarr, settings.SonarrInstances[0], "The queue could not be read.");
        using JsonDocument failed = JsonDocument.Parse(await client.GetStringAsync("/api/queue/count"));
        Assert.Equal(4, failed.RootElement.GetProperty("count").GetInt32());
        Assert.True(failed.RootElement.GetProperty("stale").GetBoolean());
        var failure = Assert.Single(failed.RootElement.GetProperty("failedReads").EnumerateArray());
        Assert.Equal("Sonarr", failure.GetProperty("kind").GetString());
        Assert.Equal(settings.SonarrInstances[0].Id, failure.GetProperty("instanceId").GetString());
    }

    private static QueueEntry Entry(int queueId, string state = "downloading", string? status = null) => new()
    {
        QueueId = queueId,
        MediaTitle = "Big Buck Bunny",
        Year = 2008,
        Languages = ["German"],
        Quality = "WEBDL-1080p",
        CustomFormatScore = 0,
        CustomFormatNames = [],
        Size = 2048,
        State = state,
        Details = new(status ?? state)
    };

    private static async Task SignInAsync(HttpClient client)
    {
        await CsrfAsync(client);
        const string password = "correct-horse-battery-staple";
        using HttpResponseMessage setup = await client.PostAsJsonAsync("/api/auth/setup",
            new { username = "testuser", password, confirmPassword = password });
        Assert.Equal(HttpStatusCode.Created, setup.StatusCode);
    }

    private static async Task CsrfAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.GetAsync("/api/auth/csrf");
        string cookie = response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", cookie.Split(';')[0]["XSRF-TOKEN=".Length..]);
    }
}
