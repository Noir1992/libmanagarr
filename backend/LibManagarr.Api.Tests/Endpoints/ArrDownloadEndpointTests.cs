using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.AspNetCore.TestHost;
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

        await AuthenticateAsync(client);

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

    [Theory]
    [InlineData("sonarr", ArrApplicationKind.Sonarr)]
    [InlineData("radarr", ArrApplicationKind.Radarr)]
    public async Task LegacyQueueLinksReadOnlyTheCurrentTitleAndNeverPromoteOldRows(string name, ArrApplicationKind kind) =>
        await CheckLiveLookupAsync(name, kind, true);

    [Theory]
    [InlineData("sonarr", ArrApplicationKind.Sonarr)]
    [InlineData("radarr", ArrApplicationKind.Radarr)]
    public async Task QueueLinksResolveTitlesAddedAfterASuccessfulSync(string name, ArrApplicationKind kind) =>
        await CheckLiveLookupAsync(name, kind, false);

    private static async Task CheckLiveLookupAsync(string name, ArrApplicationKind kind, bool legacySnapshot)
    {
        using AuthTestAppFactory original = new();
        string id = UuidV7.Create();
        var legacy = new Dictionary<string, object>
        {
            [name + "Instances"] = new[] { new { id, name, baseUrl = "http://arr.invalid", apiKey = "test" } }
        };
        await File.WriteAllTextAsync(Path.Combine(original.ConfigDirectory, "settings.json"), JsonSerializer.Serialize(legacy));
        string trusted = kind == ArrApplicationKind.Radarr ? "https://image.tmdb.org/t/p/original/live.jpg" : "https://artworks.thetvdb.com/banners/live.jpg";
        using var provider = new UpgradeProvider { PosterUrl = trusted };
        using var arr = new HttpClient(provider);
        using var factory = original.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.AddSingleton(new SonarrClient(arr));
            services.AddSingleton(new RadarrClient(arr));
            services.AddSingleton<IPosterCacheService>(new PosterProbe());
        }));
        using var client = factory.CreateClient();
        var settings = factory.Services.GetRequiredService<ISettingsService>();
        int storedId = legacySnapshot ? 7 : 42;
        var loaded = await settings.UpdateAsync(current =>
        {
            if (kind == ArrApplicationKind.Radarr)
                current.RadarrSnapshots.Add(new() { InstanceId = id, SourceId = legacySnapshot ? null : current.RadarrInstances[0].SnapshotSourceId,
                    Movies = [new() { MovieId = storedId, Title = "Old movie" }] });
            else
                current.SonarrSnapshots.Add(new() { InstanceId = id, SourceId = legacySnapshot ? null : current.SonarrInstances[0].SnapshotSourceId,
                    Series = [new() { SeriesId = storedId, Title = "Old series" }] });
        }, default);
        var instance = (kind == ArrApplicationKind.Sonarr ? loaded.SonarrInstances : loaded.RadarrInstances).Single();
        var cache = factory.Services.GetRequiredService<QueueSnapshotCache>();
        QueueEntry entry = new() { QueueId = 1, MediaId = 7, State = "queued", Languages = [], CustomFormatNames = [], Details = new("queued", []) };
        cache.Publish(kind, instance, [entry]);
        Guid connection = cache.StateFor(kind, instance)!.Connection.Id;
        await AuthenticateAsync(client);
        Task<HttpResponseMessage> Read(Guid connectionId, int mediaId) =>
            client.PostAsJsonAsync($"/api/{name}/instances/library", new
            {
                connectionId, mediaId, sonarrInstanceFilter = new[] { id }, radarrInstanceFilter = new[] { id }
            });

        using var stale = await Read(Guid.NewGuid(), 7);
        using var unrelated = await Read(connection, 8);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, unrelated.StatusCode);
        Assert.Empty(provider.Paths);

        using var response = await Read(connection, 7);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var row = Assert.Single(body.RootElement.GetProperty("instances")[0].GetProperty("rows").EnumerateArray());
        Assert.Equal("Live title", row.GetProperty(kind == ArrApplicationKind.Sonarr ? "seriesTitle" : "movieTitle").GetString());
        Assert.DoesNotContain(provider.Paths, path => path is "/api/v3/movie" or "/api/v3/series");
        var stored = await settings.GetSnapshotAsync(default);
        IInstanceSnapshot snapshot = kind == ArrApplicationKind.Sonarr ? stored.SonarrSnapshots.Single() : stored.RadarrSnapshots.Single();
        Assert.Equal(legacySnapshot ? null : instance.SnapshotSourceId, snapshot.SourceId);
        Assert.Empty(snapshot.PosterUrls);

        string posterPath = $"/api/{name}/instances/{id}/poster/7";
        using var regular = await client.GetAsync(posterPath);
        Assert.Equal(HttpStatusCode.NotFound, regular.StatusCode);
        using var poster = await client.GetAsync($"{posterPath}?connectionId={connection}");
        Assert.Equal(HttpStatusCode.OK, poster.StatusCode);
        Assert.Equal(trusted, await poster.Content.ReadAsStringAsync());

        provider.PosterUrl = trusted.Replace("live.jpg", "updated.jpg", StringComparison.Ordinal);
        using var refreshed = await Read(connection, 7);
        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
        using var changedPoster = await client.GetAsync($"{posterPath}?connectionId={connection}");
        Assert.Equal(provider.PosterUrl, await changedPoster.Content.ReadAsStringAsync());

        foreach (var url in new[] { "https://other.invalid/image.jpg", "http://image.tmdb.org/poster.jpg",
            "https://image.tmdb.org:8080/image.jpg", "https://user@image.tmdb.org/test.jpg", "invalid" })
        {
            provider.PosterUrl = url;
            using var title = await Read(connection, 7);
            Assert.Equal(HttpStatusCode.OK, title.StatusCode);
            using var denied = await client.GetAsync($"{posterPath}?connectionId={connection}");
            Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
        }

        provider.WrongId = true;
        using var failed = await Read(connection, 7);
        Assert.Equal(HttpStatusCode.Conflict, failed.StatusCode);
        Assert.Contains("librarySyncRequired", await failed.Content.ReadAsStringAsync());

        await settings.UpdateAsync(current =>
            (kind == ArrApplicationKind.Sonarr ? current.SonarrInstances : current.RadarrInstances)[0].ApiKey = "replacement", default);
        instance.ApiKey = "replacement";
        cache.Publish(kind, instance, [entry]);
        provider.Paths.Clear();
        using var replaced = await Read(cache.StateFor(kind, instance)!.Connection.Id, 7);
        Assert.Equal(HttpStatusCode.Conflict, replaced.StatusCode);
        using var stalePoster = await client.GetAsync($"{posterPath}?connectionId={connection}");
        Assert.Equal(HttpStatusCode.NotFound, stalePoster.StatusCode);
        Assert.Empty(provider.Paths);
    }

    [Theory]
    [InlineData("sonarr")]
    [InlineData("radarr")]
    [InlineData("seerr")]
    public async Task WebhookWritesRejectTheRevisionOfAReplacedConnection(string kind)
    {
        using AuthTestAppFactory factory = new();
        using var client = factory.CreateClient();
        await AuthenticateAsync(client);
        var id = UuidV7.Create();
        string path = $"/api/settings/{kind}";
        string endpoint = kind == "seerr" ? path : $"{path}/0";
        string webhook = kind == "seerr" ? $"{path}/webhook" : $"{path}/{id}/webhook";
        var first = new { id, name = "Original", baseUrl = "http://first.invalid", apiKey = "test-key" };
        using var created = await client.PutAsJsonAsync(endpoint, first);
        Assert.Equal(HttpStatusCode.NoContent, created.StatusCode);
        string revision = Assert.Single(created.Headers.GetValues(WebhookTarget.RevisionHeader));
        var settings = factory.Services.GetRequiredService<ISettingsService>();
        await settings.UpdateAsync(current =>
        {
            if (kind == "seerr")
            {
                current.Seerr!.WebhookSecret = ArrWebhookCredentials.CreateToken();
                current.Seerr.WebhookConfigured = true;
            }
            else
            {
                var instance = (kind == "radarr" ? current.RadarrInstances : current.SonarrInstances).Single();
                instance.WebhookToken = ArrWebhookCredentials.CreateToken();
                instance.WebhookVerifiedAt = DateTimeOffset.UtcNow;
            }
        }, default);
        using var replaced = await client.PutAsJsonAsync(endpoint, first with { baseUrl = "http://second.invalid" });
        Assert.Equal(HttpStatusCode.NoContent, replaced.StatusCode);
        Assert.NotEqual(revision, Assert.Single(replaced.Headers.GetValues(WebhookTarget.RevisionHeader)));

        client.DefaultRequestHeaders.Add(WebhookTarget.RevisionHeader, revision);
        using var retry = kind == "seerr"
            ? await client.PutAsJsonAsync(webhook, new { callbackUrl = "http://app/api/seerr/events" })
            : await client.PostAsJsonAsync(webhook, new { callbackBaseUrl = "http://app" });
        Assert.Equal(HttpStatusCode.Conflict, retry.StatusCode);
        using var removal = await client.DeleteAsync(webhook);
        Assert.Equal(HttpStatusCode.Conflict, removal.StatusCode);
        using var staleDelete = await client.DeleteAsync(endpoint);
        Assert.Equal(HttpStatusCode.Conflict, staleDelete.StatusCode);

        var current = await settings.GetAsync(default);
        if (kind == "seerr")
        {
            Assert.NotNull(current.Seerr);
            Assert.Null(current.Seerr.WebhookSecret);
            Assert.Null(current.Seerr.WebhookConfigured);
        }
        else
        {
            var instance = Assert.Single(kind == "radarr" ? current.RadarrInstances : current.SonarrInstances);
            Assert.Null(instance.WebhookToken);
            Assert.Null(instance.WebhookVerifiedAt);
        }

        client.DefaultRequestHeaders.Remove(WebhookTarget.RevisionHeader);
        client.DefaultRequestHeaders.Add(WebhookTarget.RevisionHeader, replaced.Headers.GetValues(WebhookTarget.RevisionHeader));
        using var validDelete = await client.DeleteAsync(endpoint);
        Assert.Equal(HttpStatusCode.NoContent, validDelete.StatusCode);
    }

    [Fact]
    public async Task ChangingSonarrKeyInvalidatesThePreviousSnapshot()
    {
        using AuthTestAppFactory factory = new();
        using var client = factory.CreateClient();
        await AuthenticateAsync(client);
        var settings = factory.Services.GetRequiredService<ISettingsService>();
        var id = UuidV7.Create();
        const string endpoint = "/api/settings/sonarr/0";
        var first = new { id, name = "Sonarr", baseUrl = "http://arr.invalid", apiKey = "old" };
        using var created = await client.PutAsJsonAsync(endpoint, first);
        Assert.Equal(HttpStatusCode.NoContent, created.StatusCode);
        var source = (await settings.GetAsync(default)).SonarrInstances.Single().SnapshotSourceId;
        await settings.UpdateAsync(s => s.SonarrSnapshots.Add(new() { InstanceId = id, SourceId = source }), default);
        var updated = first with { apiKey = "new" };
        using var success = await client.PutAsJsonAsync(endpoint, updated);
        Assert.Equal(HttpStatusCode.NoContent, success.StatusCode);
        var saved = await settings.GetAsync(default);
        Assert.Equal(updated.apiKey, saved.SonarrInstances.Single().ApiKey);
        Assert.NotEqual(source, saved.SonarrInstances.Single().SnapshotSourceId);
        Assert.Equal(source, saved.SonarrSnapshots.Single().SourceId);
    }

    private sealed class PosterProbe : IPosterCacheService
    {
        private readonly Dictionary<(string Key, int Width), PosterImage> images = [];

        public Task<PosterImage?> GetOrDownloadPosterAsync(string cacheKey, string? remoteUrl, int width, CancellationToken ct)
        {
            if (remoteUrl is null) return Task.FromResult<PosterImage?>(null);
            images.TryAdd((cacheKey, width), new PosterImage(Encoding.UTF8.GetBytes(remoteUrl), "image/jpeg"));
            return Task.FromResult<PosterImage?>(images[(cacheKey, width)]);
        }
    }

    private sealed class UpgradeProvider : HttpMessageHandler
    {
        public List<string> Paths { get; } = [];
        public bool WrongId { get; set; }
        public required string PosterUrl { get; set; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            string path = request.RequestUri!.AbsolutePath;
            Paths.Add(path);
            object payload = path switch
            {
                "/api/v3/movie/7" or "/api/v3/series/7" => new
                {
                    id = WrongId ? 8 : 7, title = "Live title", hasFile = false,
                    images = new[] { new { coverType = "poster", remoteUrl = PosterUrl } }
                },
                "/api/v3/episode" => new[] { new { id = 14, episodeNumber = 1, seasonNumber = 1, hasFile = false } },
                _ => Array.Empty<object>()
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(payload) });
        }
    }

    private static async Task AuthenticateAsync(HttpClient client)
    {
        await CsrfAsync(client);
        const string password = "correct-horse-battery-staple";
        using var setup = await client.PostAsJsonAsync("/api/auth/setup", new { username = "testuser", password, confirmPassword = password });
        Assert.Equal(HttpStatusCode.Created, setup.StatusCode);
        await CsrfAsync(client);
    }

    private static async Task CsrfAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.GetAsync("/api/auth/csrf");
        string cookie = response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", cookie.Split(';')[0]["XSRF-TOKEN=".Length..]);
    }
}
