using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace LibManagarr.Api.Tests.Endpoints;

[Collection("auth-host")]
public sealed class ArrDownloadEndpointTests
{
    [Theory]
    [InlineData("sonarr", ArrApplicationKind.Sonarr, false)]
    [InlineData("radarr", ArrApplicationKind.Radarr, false)]
    [InlineData("sonarr", ArrApplicationKind.Sonarr, true)]
    [InlineData("radarr", ArrApplicationKind.Radarr, true)]
    public async Task AuthenticatedObservationsEnrichBothLibraryRoutesAndWrongTokenOrTestDoesNotMutate(string name, ArrApplicationKind kind, bool upgrade)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        string id = UuidV7.Create();
        string secret = ArrWebhookCredentials.CreateToken();
        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync(settings =>
        {
            (kind == ArrApplicationKind.Sonarr ? settings.SonarrInstances : settings.RadarrInstances).Add(new()
            { Id = id, Name = "Test", BaseUrl = "http://arr.invalid", ApiKey = "test", WebhookToken = secret });
            settings.RadarrSnapshots.Add(new() { InstanceId = id, SyncedAt = factory.FakeTime.GetUtcNow(), Movies = [new() { MovieId = 1, HasFile = false }] });
            settings.SonarrSnapshots.Add(new() { InstanceId = id, SyncedAt = factory.FakeTime.GetUtcNow(), Series = [new() { SeriesId = 1,
                Seasons = [new() { SeasonNumber = 1, Episodes = [new() { EpisodeId = 10, HasFile = false }] }] }] });
        }, default);
        string library = $"/api/{name}/instances/{id}/library";
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(library)).StatusCode);
        await CsrfAsync(client);
        const string password = "correct-horse-battery-staple";
        using HttpResponseMessage setup = await client.PostAsJsonAsync("/api/auth/setup", new
        { username = "testuser", password, confirmPassword = password });
        Assert.Equal(HttpStatusCode.Created, setup.StatusCode);
        string Payload(string type) => JsonSerializer.Serialize(new { eventType = type, series = new { id = 1 }, movie = new { id = 1 },
            episodes = new[] { new { id = 10 } }, downloadId = "job", isUpgrade = upgrade, movieFile = new { id = 2 }, episodeFile = new { id = 2 } });
        using HttpClient webhookClient = factory.CreateCookielessClient();
        async Task Deliver(string type, string token)
        {
            using HttpRequestMessage request = new(HttpMethod.Post, $"/api/integrations/arr-events/{id}");
            request.Headers.Add(ArrWebhookCredentials.HeaderName, token);
            request.Content = new StringContent(Payload(type), Encoding.UTF8, "application/json");
            using HttpResponseMessage response = await webhookClient.SendAsync(request);
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        }
        await Deliver("Grab", "wrong-token");
        await Deliver("Test", secret);
        using (JsonDocument empty = JsonDocument.Parse(await client.GetStringAsync(library)))
            Assert.Equal(JsonValueKind.Null, empty.RootElement.GetProperty("rows")[0].GetProperty("downloadActivity").ValueKind);
        await Deliver("Grab", secret);
        using (JsonDocument active = JsonDocument.Parse(await client.GetStringAsync(library)))
        {
            Assert.Equal("loading", active.RootElement.GetProperty("rows")[0].GetProperty("downloadActivity").GetProperty("state").GetString());
            if (kind == ArrApplicationKind.Sonarr)
                Assert.Equal("loading", active.RootElement.GetProperty("rows")[0].GetProperty("seasons")[0]
                    .GetProperty("episodes")[0].GetProperty("downloadActivity").GetProperty("state").GetString());
        }
        // A completed transfer still needs importing; both library routes must expose that activity.
        using IServiceScope downloadScope = factory.Services.CreateScope();
        var downloads = downloadScope.ServiceProvider.GetRequiredService<ArrDownloadService>();
        var settings = await factory.Services.GetRequiredService<ISettingsService>().GetSnapshotAsync(default);
        var instance = (kind == ArrApplicationKind.Sonarr ? settings.SonarrInstances : settings.RadarrInstances).Find(value => value.Id == id)!;
        var keys = await downloads.GetActiveKeysAsync(kind, id, default);
        foreach (string state in new[] { "importPending", "importing", "importBlocked" })
        {
            await downloads.ReconcileQueueAsync(kind, instance, keys,
                new Dictionary<string, ArrQueueDetails>(StringComparer.OrdinalIgnoreCase)
                { ["JOB"] = new("completed", ["Import reason"], TrackedDownloadState: state) }, default);
            using JsonDocument pending = JsonDocument.Parse(await client.GetStringAsync(library));
            JsonElement row = pending.RootElement.GetProperty("rows")[0];
            Assert.Equal(state, row.GetProperty("downloadActivity").GetProperty("state").GetString());
            if (kind == ArrApplicationKind.Sonarr)
                Assert.Equal(state, row.GetProperty("seasons")[0].GetProperty("episodes")[0]
                    .GetProperty("downloadActivity").GetProperty("state").GetString());
        }
        await Deliver("Download", secret);
        await CsrfAsync(client);
        using HttpResponseMessage batch = await client.PostAsJsonAsync($"/api/{name}/instances/library",
            new { sonarrInstanceFilter = new[] { "__all__" }, radarrInstanceFilter = new[] { "__all__" } });
        Assert.Equal(HttpStatusCode.OK, batch.StatusCode);
        using JsonDocument complete = JsonDocument.Parse(await batch.Content.ReadAsStringAsync());
        void AssertNoActivity(JsonElement row)
        {
            Assert.Equal(JsonValueKind.Null, row.GetProperty("downloadActivity").ValueKind);
            if (kind == ArrApplicationKind.Sonarr)
                Assert.Equal(JsonValueKind.Null, row.GetProperty("seasons")[0].GetProperty("episodes")[0]
                    .GetProperty("downloadActivity").ValueKind);
        }
        AssertNoActivity(complete.RootElement.GetProperty("instances")[0].GetProperty("rows")[0]);
        // Old completion observations remain safe across reloads and late webhook redeliveries.
        await Deliver("Grab", secret);
        using (JsonDocument reloaded = JsonDocument.Parse(await client.GetStringAsync(library)))
            AssertNoActivity(reloaded.RootElement.GetProperty("rows")[0]);
        // The snapshot controls availability after an import, including partial series.
        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync(settings =>
        {
            settings.RadarrSnapshots.Find(snapshot => snapshot.InstanceId == id)!.Movies[0].HasFile = true;
            var seasons = settings.SonarrSnapshots.Find(snapshot => snapshot.InstanceId == id)!.Series[0].Seasons;
            seasons[0].Episodes[0].HasFile = true;
            seasons[0].Episodes.Add(new() { EpisodeId = 11, EpisodeNumber = 2, HasFile = false, Monitored = true });
        }, default);
        using (JsonDocument refreshed = JsonDocument.Parse(await client.GetStringAsync(library)))
        {
            JsonElement row = refreshed.RootElement.GetProperty("rows")[0];
            AssertNoActivity(row);
            if (kind == ArrApplicationKind.Sonarr) Assert.Equal("partial", row.GetProperty("libraryStatus").GetString());
            else Assert.True(row.GetProperty("hasFile").GetBoolean());
        }
        await CsrfAsync(client);
        using HttpResponseMessage removed = await client.DeleteAsync($"/api/settings/{name}/0");
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        var stored = await factory.Services.GetRequiredService<SqliteDownloadStore>().UpdateAsync(kind, id, rows => rows.Count,
            factory.FakeTime.GetUtcNow(), default);
        Assert.Equal(0, stored);
    }

    [Theory]
    [InlineData("sonarr", ArrApplicationKind.Sonarr)]
    [InlineData("radarr", ArrApplicationKind.Radarr)]
    public async Task LibraryLinksRejectReusedMediaIdsOnReplacementServers(string name, ArrApplicationKind kind)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        var settings = factory.Services.GetRequiredService<ISettingsService>();
        var cache = factory.Services.GetRequiredService<QueueSnapshotCache>();
        var instance = new ArrInstanceSettings { Id = UuidV7.Create(), Name = "Test", BaseUrl = "http://arr.invalid", ApiKey = "test" };
        var initial = await settings.UpdateAsync(current =>
            (kind == ArrApplicationKind.Sonarr ? current.SonarrInstances : current.RadarrInstances).Add(instance), default);
        Guid SourceOf(AppSettings current) =>
            (kind == ArrApplicationKind.Sonarr ? current.SonarrInstances : current.RadarrInstances).Single().SnapshotSourceId;
        Task StoreSnapshot(Guid? sourceId) => settings.UpdateAsync(current =>
        {
            if (kind == ArrApplicationKind.Radarr)
                current.RadarrSnapshots = [new() { InstanceId = instance.Id, SourceId = sourceId, Movies = [new() { MovieId = 7 }] }];
            else
                current.SonarrSnapshots = [new()
                {
                    InstanceId = instance.Id, SourceId = sourceId,
                    Series = [new() { SeriesId = 7, Seasons = [new() { SeasonNumber = 1, Episodes = [new() { EpisodeId = 10 }] }] }]
                }];
        }, default);

        await CsrfAsync(client);
        const string password = "correct-horse-battery-staple";
        using var setup = await client.PostAsJsonAsync("/api/auth/setup", new { username = "testuser", password, confirmPassword = password });
        Assert.Equal(HttpStatusCode.Created, setup.StatusCode);
        await CsrfAsync(client);

        async Task<HttpStatusCode> Lookup(Guid connectionId)
        {
            using var response = await client.PostAsJsonAsync($"/api/{name}/instances/library", new
            {
                connectionId, mediaId = 7, sonarrInstanceFilter = new[] { instance.Id }, radarrInstanceFilter = new[] { instance.Id }
            });
            if (response.IsSuccessStatusCode)
            {
                using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                Assert.Single(body.RootElement.GetProperty("instances")[0].GetProperty("rows").EnumerateArray());
            }
            return response.StatusCode;
        }

        cache.Publish(kind, instance, []);
        Guid original = cache.StateFor(kind, instance)!.Connection.Id;
        await StoreSnapshot(null);
        Assert.Equal(HttpStatusCode.Conflict, await Lookup(original));
        await StoreSnapshot(SourceOf(initial));
        Assert.Equal(HttpStatusCode.OK, await Lookup(original));
        instance.BaseUrl = "http://replacement.invalid";
        var replacement = await settings.UpdateAsync(current =>
            (kind == ArrApplicationKind.Sonarr ? current.SonarrInstances : current.RadarrInstances)[0].BaseUrl = instance.BaseUrl, default);
        Assert.Equal(HttpStatusCode.Conflict, await Lookup(original));
        cache.Publish(kind, instance, []);
        Assert.Equal(HttpStatusCode.Conflict, await Lookup(original));
        Guid fresh = cache.StateFor(kind, instance)!.Connection.Id;
        // Normal library reads still use the last known snapshot, but the new queue cannot open it.
        Assert.Equal(HttpStatusCode.Conflict, await Lookup(fresh));
        using var cached = await client.PostAsJsonAsync($"/api/{name}/instances/library", new
        {
            sonarrInstanceFilter = new[] { instance.Id }, radarrInstanceFilter = new[] { instance.Id }
        });
        using var cachedBody = JsonDocument.Parse(await cached.Content.ReadAsStringAsync());
        Assert.Single(cachedBody.RootElement.GetProperty("instances")[0].GetProperty("rows").EnumerateArray());
        await StoreSnapshot(SourceOf(replacement));
        Assert.Equal(HttpStatusCode.OK, await Lookup(fresh));
        Assert.Equal(HttpStatusCode.Conflict, await Lookup(original));
        cache.RetainOnly(new HashSet<ArrInstanceEvent>());
        Assert.Equal(HttpStatusCode.Conflict, await Lookup(original));
    }

    private static async Task CsrfAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.GetAsync("/api/auth/csrf");
        string cookie = response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", cookie.Split(';')[0]["XSRF-TOKEN=".Length..]);
    }
}
