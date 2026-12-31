using LibManagarr.Api.Clients;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.DependencyInjection;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace LibManagarr.Api.Tests.Endpoints;

[Collection("auth-host")]
public sealed class ScheduledTaskApiTests
{
    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task BusyInstanceRejectsEditsAndDeletionButAllowsUnrelatedChanges(ArrApplicationKind kind)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        await SetupAsync(client);
        var registry = factory.Services.GetRequiredService<ActivityRegistry>();
        string collection = kind.ToString().ToLowerInvariant();
        string route = $"/api/settings/{collection}/0";
        var instance = new { id = Guid.CreateVersion7().ToString(), name = "Media", baseUrl = "http://arr", apiKey = "key" };
        var edited = instance with { baseUrl = "http://replacement" };
        var other = instance with { id = Guid.CreateVersion7().ToString(), name = "Other", baseUrl = "http://other" };
        (await client.PutAsJsonAsync(route, instance)).EnsureSuccessStatusCode();
        var full = new Dictionary<string, object> { [collection + "Instances"] = new[] { instance, other } };
        using (var activity = registry.EnqueueSync(kind, instance.id))
        {
            Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync(route, edited)).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await client.DeleteAsync(route)).StatusCode);
            activity.MarkRunning();
            (await client.PutAsJsonAsync("/api/settings/", full)).EnsureSuccessStatusCode();
            full[collection + "Instances"] = new[] { edited };
            Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync("/api/settings/", full)).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync("/api/settings/", new { })).StatusCode);
            (await client.DeleteAsync($"/api/settings/{collection}/1")).EnsureSuccessStatusCode();
        }
        (await client.PutAsJsonAsync(route, edited)).EnsureSuccessStatusCode();
        (await client.DeleteAsync(route)).EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task NotificationsRequireLoginAndShowOnlyLatestFailures()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/notifications")).StatusCode);
        await SetupAsync(client);
        var store = factory.Services.GetRequiredService<IScheduledTaskStore>();
        var task = await store.GetAsync("arrDataSync", default);
        Assert.NotNull(task);
        using var running = factory.Services.GetRequiredService<ActivityRegistry>().StartTask("cleanup");
        foreach (bool succeeded in new[] { false, true })
        {
            Assert.True(await store.UpdateRunAsync(task.TaskKey, task.Revision, null, null, default,
                new(DateTimeOffset.UtcNow, succeeded, 42)));
            var data = await client.GetFromJsonAsync<JsonObject>("/api/notifications");
            Assert.Equal(!succeeded, data!["failedTasks"]!.AsArray().Any(key => key!.GetValue<string>() == task.TaskKey));
            Assert.Contains(data["activities"]!.AsArray(), item => item!["taskKey"]?.GetValue<string>() == "cleanup");
            Assert.Empty(data["syncTimes"]!.AsArray());
        }
    }

    [Fact]
    public async Task ActivitiesRequireLoginAndReservedInstancesRejectManualSync()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/activities")).StatusCode);
        await SetupAsync(client);
        var registry = factory.Services.GetRequiredService<ActivityRegistry>();
        var request = new { kind = "Sonarr", instanceId = "s1" };
        using (registry.TryReserveSync(ArrApplicationKind.Sonarr, "s1"))
        {
            var item = Assert.Single((await client.GetFromJsonAsync<JsonArray>("/api/activities"))!);
            Assert.Equal("queued", item!["state"]!.GetValue<string>());
            Assert.Equal("Sonarr", item["kind"]!.GetValue<string>());
            var response = await client.PostAsJsonAsync("/api/settings/sync", request);
            Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
            Assert.Contains("sync_in_progress", await response.Content.ReadAsStringAsync());
        }
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/settings/sync", request)).StatusCode);
        Assert.Empty(registry.GetSnapshot());
    }

    [Fact]
    public async Task WebhookCheckAllowsTogglingScheduleChangesAndManualRuns()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        const string route = "/api/settings/tasks/webhookCheck";
        const string issues = "/api/settings/webhook-issues";
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(issues)).StatusCode);
        await SetupAsync(client);
        var payload = Configuration();
        payload["enabled"] = false;
        using var disabled = await client.PutAsJsonAsync(route, payload);
        disabled.EnsureSuccessStatusCode();
        var saved = await disabled.Content.ReadFromJsonAsync<JsonObject>();
        Assert.False(saved!["enabled"]!.GetValue<bool>());
        Assert.Null(saved["nextRunAt"]);
        payload["revision"] = saved["revision"]!.DeepClone();
        payload["enabled"] = true;
        using var update = await client.PutAsJsonAsync(route, payload);
        update.EnsureSuccessStatusCode();
        var result = await update.Content.ReadFromJsonAsync<JsonObject>();
        Assert.True(result!["canDisable"]!.GetValue<bool>());
        Assert.True(result["enabled"]!.GetValue<bool>());
        Assert.NotNull(result["nextRunAt"]);
        Assert.Equal(2, result["intervalValue"]!.GetValue<int>());
        var store = factory.Services.GetRequiredService<IWebhookIssueStore>();
        var now = factory.FakeTime.GetUtcNow();
        var settings = factory.Services.GetRequiredService<ISettingsService>();
        var id = Guid.CreateVersion7().ToString();
        await settings.UpdateAsync(app => app.SonarrInstances.Add(new()
        {
            Id = id, Name = "Series", BaseUrl = "http://sonarr", ApiKey = "private", WebhookAgentId = 4
        }), default);
        WebhookIssue issue = new(ArrApplicationKind.Sonarr, id, WebhookIssueReason.WebhookMissing, null, now, now);
        await store.SaveAsync(issue, default);
        var visible = Assert.Single((await client.GetFromJsonAsync<JsonArray>(issues))!);
        Assert.Equal("Sonarr", visible!["kind"]!.GetValue<string>());
        Assert.Equal("WebhookMissing", visible["reason"]!.GetValue<string>());
        Assert.Equal(id, visible["instanceId"]!.GetValue<string>());
        Assert.DoesNotContain("private", visible.ToJsonString());
        await settings.UpdateAsync(app => app.SonarrInstances.Clear(), default);
        Assert.Empty((await client.GetFromJsonAsync<JsonArray>(issues))!);
        (await client.PostAsync(route + "/run", null)).EnsureSuccessStatusCode();
        Assert.Empty(await store.GetAllAsync(default));
    }

    private const string TaskRoute = "/api/settings/tasks/arrDataSync";

    [Fact]
    public async Task TaskRoutes_RequireAuthenticationAndCsrf()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/settings/tasks")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsync(TaskRoute + "/run", null)).StatusCode);
        await SetupAsync(client);
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        using HttpResponseMessage response = await client.PutAsJsonAsync(TaskRoute, Configuration());
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync(TaskRoute + "/run", null)).StatusCode);
    }

    [Fact]
    public async Task AuthorizedTaskContract_ListsUpdatesAndRunsIndividualTasks_RejectsStaleAndProtectedChanges()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        await SetupAsync(client);
        JsonArray tasks = (await client.GetFromJsonAsync<JsonArray>("/api/settings/tasks"))!;
        Assert.Equal(6, tasks.Count);
        Assert.Contains(tasks, task => task!["taskKey"]!.GetValue<string>() == "watchDataSync");
        JsonObject sync = tasks.Single(task => task!["taskKey"]!.GetValue<string>() == "arrDataSync")!.AsObject();
        JsonObject cleanup = tasks.Single(task => task!["taskKey"]!.GetValue<string>() == "cleanup")!.AsObject();
        JsonObject health = tasks.Single(task => task!["taskKey"]!.GetValue<string>() == "symlinkHealthCheck")!.AsObject();
        JsonObject release = tasks.Single(task => task!["taskKey"]!.GetValue<string>() == "releaseCheck")!.AsObject();
        Assert.True(sync["canRunManually"]!.GetValue<bool>());
        Assert.True(sync["enabled"]!.GetValue<bool>());
        Assert.True(cleanup["readOnly"]!.GetValue<bool>());
        Assert.True(cleanup["canRunManually"]!.GetValue<bool>());
        Assert.True(health["enabled"]!.GetValue<bool>());
        Assert.False(health["readOnly"]!.GetValue<bool>());
        Assert.True(health["canRunManually"]!.GetValue<bool>());
        // The release check shows up listed and manually runnable but stays uneditable; its manual
        // run is not exercised here because that would send the real GitHub look-up out of the test.
        Assert.True(release["enabled"]!.GetValue<bool>());
        Assert.True(release["readOnly"]!.GetValue<bool>());
        Assert.True(release["canRunManually"]!.GetValue<bool>());
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsJsonAsync("/api/settings/tasks/releaseCheck", Configuration())).StatusCode);
        Assert.Equal(0, sync["revision"]!.GetValue<int>());
        JsonObject payload = Configuration();
        using HttpResponseMessage update = await client.PutAsJsonAsync(TaskRoute, payload);
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);
        JsonObject updated = (await update.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.Equal(1, updated["revision"]!.GetValue<int>());
        Assert.True(updated["enabled"]!.GetValue<bool>());
        Assert.True(updated["nextRunAt"]!.GetValue<DateTimeOffset>() > factory.FakeTime.GetUtcNow());
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync(TaskRoute, payload)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsJsonAsync("/api/settings/tasks/cleanup", Configuration())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PutAsJsonAsync("/api/settings/tasks/unknown", payload)).StatusCode);
        using HttpResponseMessage cleanupRun = await client.PostAsync("/api/settings/tasks/cleanup/run", null);
        Assert.Equal(HttpStatusCode.OK, cleanupRun.StatusCode);
        JsonObject completedCleanup = (await cleanupRun.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.Equal(factory.FakeTime.GetUtcNow(), completedCleanup["lastRunAt"]!.GetValue<DateTimeOffset>());
        Assert.Equal(cleanup["nextRunAt"]!.GetValue<DateTimeOffset>(), completedCleanup["nextRunAt"]!.GetValue<DateTimeOffset>());
        Assert.True(completedCleanup["readOnly"]!.GetValue<bool>());
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync("/api/settings/tasks/unknown/run", null)).StatusCode);
        string settingsFile = Path.Combine(factory.ConfigDirectory, "settings.json");
        string beforeRun = await File.ReadAllTextAsync(settingsFile);
        using HttpResponseMessage run = await client.PostAsync(TaskRoute + "/run", null);
        Assert.Equal(HttpStatusCode.OK, run.StatusCode);
        JsonObject completed = (await run.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.Equal(factory.FakeTime.GetUtcNow(), completed["lastRunAt"]!.GetValue<DateTimeOffset>());
        Assert.Equal(beforeRun, await File.ReadAllTextAsync(settingsFile));
        Assert.False((await client.GetFromJsonAsync<JsonObject>("/api/settings"))!.ContainsKey("scheduledTasks"));
        // The ambiguous previous routes are gone.
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync("/api/settings/tasks/run", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PutAsJsonAsync("/api/settings/tasks", payload)).StatusCode);
    }

    [Theory]
    [InlineData("intervalValue", "0")]
    [InlineData("intervalValue", "1001")]
    [InlineData("timeHour", "24")]
    [InlineData("timeMinute", "-1")]
    [InlineData("everyNDays", "3651")]
    [InlineData("scheduleMode", "99")]
    [InlineData("intervalUnit", "99")]
    [InlineData("revision", "-1")]
    [InlineData("lastRunAt", "\"2020-01-01T00:00:00Z\"")]
    [InlineData("nextRunAt", "null")]
    [InlineData("readOnly", "false")]
    [InlineData("canRunManually", "true")]
    [InlineData("taskKey", "\"cleanup\"")]
    public async Task InvalidOrStoreOwnedInput_IsRejectedWithoutMutation(string key, string value)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        await SetupAsync(client);
        JsonObject payload = Configuration();
        payload[key] = JsonNode.Parse(value);
        using HttpResponseMessage response = await client.PutAsJsonAsync(TaskRoute, payload);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        JsonArray tasks = (await client.GetFromJsonAsync<JsonArray>("/api/settings/tasks"))!;
        Assert.All(tasks, task => Assert.Equal(0, task!["revision"]!.GetValue<int>()));
    }

    [Theory]
    [InlineData("/api/settings")]
    [InlineData("/api/settings/general")]
    public async Task GeneralSettings_RejectLegacyTaskPayload(string route)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        await SetupAsync(client);
        using HttpResponseMessage response = await client.PutAsJsonAsync(route,
            new { language = "En", theme = "System", scheduledTasks = new { arrDataSync = new { enabled = true } } });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using JsonDocument problem = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        Assert.True(problem.RootElement.GetProperty("errors").TryGetProperty("scheduledTasks", out _));
    }

    private static JsonObject Configuration() => new()
    {
        ["revision"] = 0, ["enabled"] = true, ["scheduleMode"] = "Interval", ["intervalUnit"] = "Hour",
        ["intervalValue"] = 2, ["timeHour"] = 0, ["timeMinute"] = 0, ["everyNDays"] = 1
    };

    [Fact]
    public async Task PlaybackConnections_KeepSecretBoundToUrl_AndRunThroughTaskApi()
    {
        using AuthTestAppFactory original = new();
        using var factory = WithPlayback(original, new DiagnosticProvider());
        using HttpClient client = factory.CreateClient();
        const string url = "/api/playback/servers";
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(url)).StatusCode);
        await SetupAsync(client);
        var server = new MediaServer("", "Home", "https://example.test/", "secret",
            ["library"], ["user"], []);
        var saved = await client.PutAsJsonAsync(url, server);
        saved.EnsureSuccessStatusCode();
        var response = (await saved.Content.ReadFromJsonAsync<JsonObject>())!;
        Assert.False(response.ContainsKey("enabled"));
        var item = response.Deserialize<MediaServer>(JsonSerializerOptions.Web)!;
        Assert.Empty(item.ApiKey);
        Assert.DoesNotContain("secret", await client.GetStringAsync(url));
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/playback/test",
            item with { BaseUrl = "https://other.test" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync(url, item with { UserIds = [] })).StatusCode);
        (await client.PutAsJsonAsync(url, item with { Name = "Renamed" })).EnsureSuccessStatusCode();
        (await client.DeleteAsync(url + "/" + item.Id)).EnsureSuccessStatusCode();
        var run = await client.PostAsync("/api/settings/tasks/watchDataSync/run", null);
        run.EnsureSuccessStatusCode();
        Assert.True((await run.Content.ReadFromJsonAsync<JsonObject>())!["lastAttempt"]!["succeeded"]!.GetValue<bool>());
        Assert.Empty((await client.GetFromJsonAsync<JsonArray>("/api/playback/history"))!);
        Assert.Empty((await client.GetFromJsonAsync<JsonArray>(url))!);
    }

    [Fact]
    public async Task PlaybackAccounts_ExposeTheJellyfinIdForAutomaticMapping()
    {
        using AuthTestAppFactory original = new();
        using var factory = original.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.AddHttpClient<SeerrClient>().ConfigurePrimaryHttpMessageHandler(() => new SeerrUsersHandler())));
        using var client = factory.CreateClient();
        await SetupAsync(client);
        const string url = "/api/playback/accounts";
        Assert.Empty((await client.GetFromJsonAsync<SeerrAccountChoice[]>(url))!);
        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync(s => s.Seerr = new SeerrInstanceSettings
        { BaseUrl = "http://seerr", ApiKey = "key" }, default);
        Assert.Equal([new("7", "Alex", "abc"), new("8", "Sam", null)],
            (await client.GetFromJsonAsync<SeerrAccountChoice[]>(url))!);
    }

    private sealed class SeerrUsersHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new
                {
                    pageInfo = new { results = 2 },
                    results = new object[] { new { id = 7, displayName = "Alex", jellyfinUserId = "abc" }, new { id = 8, username = "Sam" } }
                })
            });
    }

    [Fact]
    public async Task RemovingOnlyTheJellyfinInstanceRequiresAnExplicitChoiceWhenAWebhookExists()
    {
        using AuthTestAppFactory factory = new();
        using var client = factory.CreateClient();
        await SetupAsync(client);
        var store = factory.Services.GetRequiredService<PlaybackStore>();
        var home = new MediaServer("home", "Home", "https://example.test", "secret", ["library"], ["user"], [],
            WebhookSecret: ArrWebhookCredentials.CreateToken(), CallbackBaseUrl: "https://lm.test");
        await store.SaveAsync(store.Servers, [home], [], null, default);
        const string url = "/api/playback/servers/home";
        Assert.Equal(HttpStatusCode.Conflict, (await client.DeleteAsync(url)).StatusCode);
        Assert.Equal(home, Assert.Single(store.Servers));
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync(url + "?localOnly=true")).StatusCode);
        Assert.Empty(store.Servers);
    }

    private static Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> WithPlayback(
        AuthTestAppFactory original, IPlaybackProvider provider)
        => original.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IPlaybackProvider>();
            services.AddSingleton(provider);
        }));

    private sealed class DiagnosticProvider : IPlaybackProvider
    {
        public string Provider => "jellyfin";
        public bool Offline { get; set; }
        public TaskCompletionSource? Pause { get; set; }
        public TaskCompletionSource Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public Func<Task>? DuringProbe { get; set; }
        public async Task<string> ReadServerIdAsync(MediaServer server, CancellationToken token)
        {
            if (Offline || server.BaseUrl == "https://offline.test") throw new HttpRequestException();
            if (DuringProbe != null) await DuringProbe();
            return server.BaseUrl == "https://second.test" ? "second" : "jelly-home";
        }
        public Task<PlaybackOptions> DiscoverAsync(MediaServer server, CancellationToken token) => throw new NotSupportedException();
        public async Task<PlaybackResult> ReadAsync(MediaServer server, CancellationToken token)
        {
            Started.TrySetResult();
            if (Pause != null) await Pause.Task.WaitAsync(token);
            return new([new(server.Id + "/alex", "Alex", new() { ["m:42"] = PlaybackStatus.Watched }, null)], []);
        }
        public Task<PlaybackResult> InspectAsync(MediaServer server, CancellationToken token)
        {
            if (server.Name == "Offline") throw new HttpRequestException();
            return Task.FromResult(new PlaybackResult([], [new("Jellyfin", server.Name, "movie", "missingTmdb")]));
        }
    }

    private const string PlaybackUrl = "/api/playback/servers";
    private static readonly MediaServer Home = new("", "Home", "https://home.test", "first", ["library"], ["alex"], []);

    private static async Task<MediaServer> SaveServer(HttpClient client, MediaServer server)
    {
        using var response = await client.PutAsJsonAsync(PlaybackUrl, server);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<MediaServer>())!;
    }

    private static async Task AssertConflict(HttpResponseMessage response, string code)
    {
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(code, (await response.Content.ReadFromJsonAsync<JsonObject>())!["code"]!.GetValue<string>());
    }

    private static async Task AddMovie(IServiceProvider services)
    {
        var settings = services.GetRequiredService<ISettingsService>();
        var app = await settings.GetAsync(default);
        string id = Guid.CreateVersion7().ToString();
        app.RadarrInstances.Add(new() { Id = id, Name = "Films" });
        app.RadarrSnapshots.Add(new() { InstanceId = id, Movies = [new() { MovieId = 1, TmdbId = 42, File = new() }] });
        await settings.SaveAsync(app, default);
    }

    [Fact]
    public async Task ReconnectContinuesExistingUsersAfterRestartAndExplicitDeletionForgetsThem()
    {
        using AuthTestAppFactory original = new();
        var provider = new DiagnosticProvider();
        using var factory = WithPlayback(original, provider);
        using var client = factory.CreateClient();
        await SetupAsync(client);
        using var scope = factory.Services.CreateScope();
        await AddMovie(scope.ServiceProvider);
        var store = scope.ServiceProvider.GetRequiredService<PlaybackStore>();
        var sync = scope.ServiceProvider.GetRequiredService<PlaybackService>();
        var home = await SaveServer(client, Home);
        await sync.ExecuteAsync(default);
        var alex = Assert.Single(store.Users).Id;
        var last = store.Status.LastObserved;
        Assert.NotNull(last);
        const string history = "/api/playback/history";
        const string status = "/api/playback/status";
        Assert.Equal(HttpStatusCode.Conflict, (await client.DeleteAsync(history)).StatusCode);
        var moved = Home with { Name = "Renamed", ApiKey = "replacement", BaseUrl = "https://new.test" };
        await AssertConflict(await client.PutAsJsonAsync(PlaybackUrl, moved), "alreadyConnected");
        await AssertConflict(await client.PutAsJsonAsync(PlaybackUrl, Home with { Id = home.Id, BaseUrl = "https://second.test" }), "differentServer");
        var url = PlaybackUrl + "/" + home.Id;
        (await client.DeleteAsync(url)).EnsureSuccessStatusCode();
        await store.InitializeAsync(default);
        Assert.Empty(store.Users);
        Assert.Equal(new PlaybackHistoryStatus(false, true, last), await client.GetFromJsonAsync<PlaybackHistoryStatus>(status));
        Assert.Equal(home.Id, (await SaveServer(client, moved)).Id);
        Assert.Equal("replacement", Assert.Single(store.Servers).ApiKey);
        await sync.ExecuteAsync(default);
        Assert.Equal(alex, Assert.Single(store.Users).Id);
        Assert.All(await store.HistoryAsync(null, null, default), point => Assert.Equal(alex, Assert.Single(point.Users).Id));
        var second = await SaveServer(client, Home with { BaseUrl = "https://second.test" });
        await AssertConflict(await client.DeleteAsync(url + "?deleteHistory=true"), "connected");
        (await client.DeleteAsync(PlaybackUrl + "/" + second.Id)).EnsureSuccessStatusCode();
        Assert.True(store.HasHistory);
        (await client.DeleteAsync(url + "?deleteHistory=true")).EnsureSuccessStatusCode();
        Assert.Equal(new PlaybackHistoryStatus(false, false, null), await client.GetFromJsonAsync<PlaybackHistoryStatus>(status));
        var fresh = await SaveServer(client, Home);
        Assert.NotEqual(home.Id, fresh.Id);
        await sync.ExecuteAsync(default);
        (await client.DeleteAsync(PlaybackUrl + "/" + fresh.Id)).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync(history)).StatusCode);
        Assert.Empty(await store.HistoryAsync(null, null, default));
        Assert.NotEqual(fresh.Id, (await SaveServer(client, Home)).Id);
    }

    [Fact]
    public async Task LegacyAddressChangesCheckTheOriginalWhenReachableAndLocalEditsWorkOffline()
    {
        using AuthTestAppFactory original = new();
        var provider = new DiagnosticProvider();
        using var factory = WithPlayback(original, provider);
        using var client = factory.CreateClient();
        await SetupAsync(client);
        var store = factory.Services.GetRequiredService<PlaybackStore>();
        var legacy = Home with { Id = "legacy" };
        await store.SaveAsync(store.Servers, [legacy], [], null, default);
        await AssertConflict(await client.PutAsJsonAsync(PlaybackUrl, Home), "alreadyConnected");
        var moved = legacy with { BaseUrl = "https://second.test" };
        await AssertConflict(await client.PutAsJsonAsync(PlaybackUrl, moved), "differentServer");
        provider.Offline = true;
        Assert.Equal(HttpStatusCode.BadGateway, (await client.PutAsJsonAsync(PlaybackUrl, Home)).StatusCode);
        Assert.Equal(HttpStatusCode.BadGateway, (await client.PutAsJsonAsync(PlaybackUrl, moved)).StatusCode);
        Assert.Equal("New", (await SaveServer(client, legacy with { Name = "New" })).Name);
        provider.Offline = false;
        await store.SaveAsync(store.Servers, [legacy with { BaseUrl = "https://offline.test" }], [], null, default);
        Assert.Equal("legacy", (await SaveServer(client, moved)).Id);
        await AssertConflict(await client.PutAsJsonAsync(PlaybackUrl, legacy), "differentServer");
        await store.SaveAsync(store.Servers, [moved with { WebhookSecret = "configured" }], [], null, default);
        await AssertConflict(await client.PutAsJsonAsync(PlaybackUrl, legacy), "webhookActive");
    }

    [Fact]
    public async Task SavingWhileAnotherEditorChangesTheConnectionRejectsStaleData()
    {
        using AuthTestAppFactory original = new();
        var provider = new DiagnosticProvider();
        using var factory = WithPlayback(original, provider);
        using var client = factory.CreateClient();
        await SetupAsync(client);
        var store = factory.Services.GetRequiredService<PlaybackStore>();
        var home = await SaveServer(client, Home);
        provider.DuringProbe = () => store.SaveAsync(store.Servers, [store.Servers[0] with { Name = "Updated" }], [], null, default);
        await AssertConflict(await client.PutAsJsonAsync(PlaybackUrl,
            Home with { Id = home.Id, BaseUrl = "https://new.test" }), "changed");
        Assert.Equal("Updated", Assert.Single(store.Servers).Name);
        provider.DuringProbe = null;
        Assert.Equal(home.Id, (await SaveServer(client, Home with { Id = home.Id, BaseUrl = "https://new.test" })).Id);
    }

    [Fact]
    public async Task DeletingDuringSyncWaitsForTheMeasurementAndThenClearsIt()
    {
        using AuthTestAppFactory original = new();
        var provider = new DiagnosticProvider { Pause = new(TaskCreationOptions.RunContinuationsAsynchronously) };
        using var factory = WithPlayback(original, provider);
        using var client = factory.CreateClient();
        await SetupAsync(client);
        using var scope = factory.Services.CreateScope();
        await AddMovie(scope.ServiceProvider);
        var store = scope.ServiceProvider.GetRequiredService<PlaybackStore>();
        var server = await SaveServer(client, Home);
        var sync = scope.ServiceProvider.GetRequiredService<PlaybackService>().ExecuteAsync(default);
        await provider.Started.Task.WaitAsync(TimeSpan.FromSeconds(5));
        var removal = client.DeleteAsync(PlaybackUrl + "/" + server.Id + "?deleteHistory=true");
        try { Assert.NotSame(removal, await Task.WhenAny(removal, Task.Delay(100))); }
        finally { provider.Pause.SetResult(); }
        await sync;
        Assert.Equal(HttpStatusCode.NoContent, (await removal).StatusCode);
        Assert.Empty(store.Servers);
        Assert.Empty(store.Users);
        Assert.False(store.HasHistory);
    }

    [Fact]
    public async Task Diagnostics_UseOnlyTheSelectedSavedServerAndLeaveHistoryUntouched()
    {
        using AuthTestAppFactory original = new();
        using var factory = original.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IPlaybackProvider>();
            services.AddSingleton<IPlaybackProvider>(new DiagnosticProvider());
        }));
        using var client = factory.CreateClient();
        const string url = "/api/playback/servers";
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync(url + "/home/diagnostics")).StatusCode);
        await SetupAsync(client);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(url + "/unknown/diagnostics")).StatusCode);
        var store = factory.Services.GetRequiredService<PlaybackStore>();
        var home = new MediaServer("home", "Home", "https://example.test", "secret", ["library"], ["user"], []);
        await store.SaveAsync(store.Servers, [home, home with { Id = "other", Name = "Offline" }], [], null, default);
        var body = await client.GetStringAsync(url + "/home/diagnostics");
        Assert.DoesNotContain("secret", body);
        Assert.Equal("Home", Assert.Single(JsonNode.Parse(body)!.AsArray())!["title"]!.GetValue<string>());
        Assert.Equal(HttpStatusCode.BadGateway, (await client.GetAsync(url + "/other/diagnostics")).StatusCode);
        Assert.Empty(store.Users);
        Assert.Empty(await store.HistoryAsync(null, null, default));
    }

    [Fact]
    public async Task WatchFilters_AreAppliedToLibraryQueriesForSelectedUsers()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        await SetupAsync(client);
        var settings = factory.Services.GetRequiredService<ISettingsService>();
        var app = await settings.GetAsync(default);
        string instanceId = Guid.CreateVersion7().ToString();
        app.RadarrInstances.Add(new() { Id = instanceId, Name = "Films" });
        app.RadarrSnapshots.Add(new() { InstanceId = instanceId, Movies = [new() { MovieId = 1, TmdbId = 42 }] });
        await settings.SaveAsync(app, default);
        var store = factory.Services.GetRequiredService<PlaybackStore>();
        PlaybackUser[] users = [new("home/a", "Alex", new() { ["m:42"] = PlaybackStatus.Watched }, null),
            new("home/b", "Bo", new() { ["m:42"] = PlaybackStatus.Unwatched }, null)];
        await store.SaveAsync(store.Servers, [], users, null, default);
        const string url = "/api/radarr/instances/library";
        var options = await client.PostAsJsonAsync(url + "/filter-values", new { instanceIds = new[] { instanceId } });
        options.EnsureSuccessStatusCode();
        Assert.Equal(2, (await options.Content.ReadFromJsonAsync<RadarrLibraryFilterValuesResponse>())!.PlaybackUsers.Length);
        async Task<int> CountAsync(string user)
        {
            var response = await client.PostAsJsonAsync(url, new LibraryRequestFilter
            {
                Watched = "watched", WatchedBy = [user], RadarrInstanceFilter = [instanceId]
            });
            var library = await response.Content.ReadFromJsonAsync<RadarrLibraryBatchResponse>();
            return library!.Instances.Single().Rows.Count;
        }
        Assert.Equal(1, await CountAsync("home/a"));
        Assert.Equal(0, await CountAsync("home/b"));
    }

    private static async Task SetupAsync(HttpClient client)
    {
        await SetCsrfAsync(client);
        using HttpResponseMessage setup = await client.PostAsJsonAsync("/api/auth/setup", new
        {
            username = "testuser", password = "correct-horse-battery-staple", confirmPassword = "correct-horse-battery-staple"
        });
        Assert.Equal(HttpStatusCode.Created, setup.StatusCode);
        await SetCsrfAsync(client);
    }

    private static async Task SetCsrfAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.GetAsync("/api/auth/csrf");
        string cookie = response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", cookie.Split(';')[0]["XSRF-TOKEN=".Length..]);
    }
}
