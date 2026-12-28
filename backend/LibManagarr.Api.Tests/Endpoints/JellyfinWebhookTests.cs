using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace LibManagarr.Api.Tests.Endpoints;

[Collection("auth-host")]
public sealed class JellyfinWebhookTests
{
    private static readonly Guid User = Guid.NewGuid();
    private static readonly MediaServer Server = new("home", "Home", "https://jellyfin", "key",
        ["movies"], [User.ToString("N")], []);

    private sealed class Plugin : HttpMessageHandler
    {
        public bool Installed { get; set; } = true;
        public bool Denied { get; set; }
        public JsonObject Config { get; private set; } = new()
        {
            ["GenericOptions"] = new JsonArray(new JsonObject { ["WebhookName"] = "Existing", ["WebhookUri"] = "https://other" }),
            ["ServerUrl"] = "https://jellyfin"
        };
        public JsonArray Hooks => Config["GenericOptions"]!.AsArray();
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Assert.Equal("Token=\"key\"", request.Headers.Authorization?.Parameter);
            if (Denied) return new(HttpStatusCode.Forbidden);
            if (request.RequestUri!.AbsolutePath == "/Plugins")
                return new(HttpStatusCode.OK) { Content = new StringContent(Installed
                    ? """[{"Id":"71552a5a5c5c4350a2aeebe451a30173","Name":"Webhook","Status":"Active"}]"""
                    : "[]", Encoding.UTF8, "application/json") };
            Assert.EndsWith("/Configuration", request.RequestUri.AbsolutePath);
            if (request.Method == HttpMethod.Post)
            {
                Config = (await request.Content!.ReadFromJsonAsync<JsonObject>(token))!;
                return new(HttpStatusCode.NoContent);
            }
            return new(HttpStatusCode.OK) { Content = JsonContent.Create(Config) };
        }
    }

    [Fact]
    public async Task ConfiguresOnlyOwnedDestinationAndLeavesScheduleAlone()
    {
        using AuthTestAppFactory factory = new();
        var store = factory.Services.GetRequiredService<PlaybackStore>();
        await store.SaveAsync(store.Servers, [Server], [], null, default);
        var tasks = factory.Services.GetRequiredService<ScheduledTaskService>();
        var plugin = new Plugin();
        using HttpClient client = new(plugin);
        var service = new JellyfinWebhookService(client, store);
        Assert.False((await service.GetAsync("home", default)).Configured);
        var configured = await service.UpdateAsync("home", new("https://lm.example/root/"), default);
        Assert.True(configured.Configured);
        Assert.Equal(2, plugin.Hooks.Count);
        var hook = plugin.Hooks[1]!;
        Assert.Equal("https://lm.example/root/api/playback/events/home", hook["WebhookUri"]!.ToString());
        Assert.Equal("https://jellyfin", plugin.Config["ServerUrl"]!.ToString());
        Assert.Contains("UserDataSaved", hook["NotificationTypes"]!.ToString());
        Assert.Contains("{{ItemId}}", Encoding.UTF8.GetString(Convert.FromBase64String(hook["Template"]!.ToString())));
        Assert.Equal(store.Servers[0].WebhookSecret, hook["Headers"]![0]!["Value"]!.ToString());
        Assert.Equal(1, (await tasks.GetAsync("watchDataSync", default)).IntervalValue);
        var unchanged = store.Servers[0].WebhookSecret;
        await service.UpdateAsync("home", new("https://lm.example/root"), default);
        Assert.Equal(unchanged, store.Servers[0].WebhookSecret);
        hook["EnableEpisodes"] = false;
        Assert.False((await service.GetAsync("home", default)).Configured);
        await service.UpdateAsync("home", new("https://lm.example/root"), default);
        Assert.True((await service.GetAsync("home", default)).Configured);
        var oldSecret = store.Servers[0].WebhookSecret;
        await service.UpdateAsync("home", new("https://new.example"), default);
        Assert.NotEqual(oldSecret, store.Servers[0].WebhookSecret);
        Assert.Equal(1, (await tasks.GetAsync("watchDataSync", default)).IntervalValue);
        Assert.Equal(2, plugin.Hooks.Count);
        Assert.True((await service.GetAsync("home", default)).Configured);
        await service.UpdateAsync("home", null, default);
        Assert.Null(store.Servers[0].WebhookSecret);
        Assert.Equal("Existing", Assert.Single(plugin.Hooks)!["WebhookName"]!.ToString());
    }

    [Fact]
    public async Task DoesNotReplaceForeignHookOrWriteOnMissingPluginOrInvalidInput()
    {
        using AuthTestAppFactory factory = new();
        var store = factory.Services.GetRequiredService<PlaybackStore>();
        await store.SaveAsync(store.Servers, [Server], [], null, default);
        var plugin = new Plugin { Installed = false };
        using HttpClient client = new(plugin);
        var service = new JellyfinWebhookService(client, store);
        async Task<int> Attempt(string url = "https://lm.example") =>
            (await Assert.ThrowsAsync<ApiProblemException>(() => service.UpdateAsync("home", new(url), default))).StatusCode;
        Assert.Equal(400, await Attempt("https://user:pass@lm.example"));
        Assert.Equal(424, await Attempt());
        plugin.Denied = true;
        Assert.Equal(403, await Attempt());
        plugin.Installed = true;
        plugin.Denied = false;
        plugin.Hooks[0]!["WebhookName"] = "LibManagarr (home)";
        Assert.Equal(409, await Attempt());
        Assert.Single(plugin.Hooks);
        Assert.Null(store.Servers[0].WebhookSecret);
    }

    [Fact]
    public async Task ReceivesOnlyAuthenticatedBoundedCallbacksAndProtectsConfiguration()
    {
        using AuthTestAppFactory factory = new();
        using var client = factory.CreateCookielessClient();
        var store = factory.Services.GetRequiredService<PlaybackStore>();
        string secret = ArrWebhookCredentials.CreateToken();
        await store.SaveAsync(store.Servers, [Server with { WebhookSecret = secret }], [], null, default);
        const string url = "/api/playback/events/home";
        var body = $$"""{"event":"PlaybackStop","user":"{{User}}","item":"{{Guid.NewGuid()}}"}""";
        async Task<HttpStatusCode> Send(string json, string? key)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, url) { Content = new StringContent(json) };
            if (key != null) request.Headers.Add(ArrWebhookCredentials.HeaderName, key);
            using var response = await client.SendAsync(request);
            return response.StatusCode;
        }
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/playback/servers/home/webhook")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, await Send(body, null));
        Assert.Equal(HttpStatusCode.NotFound, await Send(body, "invalid"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Send(new string('x', 4097), secret));
        Assert.Equal(HttpStatusCode.BadRequest, await Send("invalid", secret));
        Assert.Equal(HttpStatusCode.BadRequest, await Send("{}", secret));
        Assert.Equal(HttpStatusCode.Accepted, await Send(body, secret));
    }
}
