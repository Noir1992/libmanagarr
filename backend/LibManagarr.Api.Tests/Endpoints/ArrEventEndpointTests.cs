using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LibManagarr.Api.Endpoints;
using LibManagarr.Api.Models;
using LibManagarr.Api.Models.Auth;
using LibManagarr.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace LibManagarr.Api.Tests.Endpoints;

[Collection("auth-host")]
public sealed class ArrEventEndpointTests
{
    [Theory]
    [InlineData(ArrApplicationKind.Sonarr, "Grab")]
    [InlineData(ArrApplicationKind.Sonarr, "Download")]
    [InlineData(ArrApplicationKind.Radarr, "MovieAdded")]
    public async Task AuthenticatedWebhookWithoutCookieOrCsrfQueuesOnlyItsInstance(ArrApplicationKind kind, string eventType)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        ArrInstanceSettings instance = await SeedAsync(factory, kind);
        using HttpResponseMessage response = await PostAsync(client, instance.Id, instance.WebhookToken, $$"""{"eventType":"{{eventType}}"}""");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        factory.FakeTime.Advance(ArrEvents.QuietWindow);
        using CancellationTokenSource deadline = new(TimeSpan.FromSeconds(5));
        ArrInstanceEvent received = Assert.Single(await factory.Services.GetRequiredService<ArrEvents>().WaitForBatchAsync(deadline.Token));
        Assert.Equal(kind, received.Kind);
        Assert.Equal(instance.Id, received.InstanceId);

        using HttpResponseMessage login = await client.PostAsJsonAsync("/api/auth/login", new { username = "test", password = "wrong" });
        Assert.Equal(HttpStatusCode.BadRequest, login.StatusCode);
        Assert.Contains(AuthErrorCodes.InvalidCsrfToken, await login.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr, "Grab", true)]
    [InlineData(ArrApplicationKind.Sonarr, "Download", true)]
    [InlineData(ArrApplicationKind.Radarr, "ManualInteractionRequired", true)]
    [InlineData(ArrApplicationKind.Radarr, "MovieDelete", true)]
    [InlineData(ArrApplicationKind.Sonarr, "EpisodeFileDelete", true)]
    [InlineData(ArrApplicationKind.Sonarr, "Rename", false)]
    [InlineData(ArrApplicationKind.Radarr, "Test", false)]
    public async Task QueueRefreshIsScopedToTheAuthenticatedInstance(ArrApplicationKind kind, string eventType, bool refresh)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        var instance = await SeedAsync(factory, kind);
        using var response = await PostAsync(client, instance.Id, instance.WebhookToken, $$"""{"eventType":"{{eventType}}"}""");
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        var batch = factory.Services.GetRequiredService<QueueUpdateSignals>().Take();
        if (refresh) Assert.Equal(new ArrInstanceEvent(kind, instance.Id), Assert.Single(batch));
        else Assert.Empty(batch);
    }

    [Theory]
    [InlineData("wrong")]
    [InlineData("missing")]
    [InlineData("unknown")]
    [InlineData("unconfigured")]
    [InlineData("duplicate-header")]
    public async Task UnauthenticatedRequestIsIndistinguishableAndDoesNotQueueWork(string scenario)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        ArrInstanceSettings instance = await SeedAsync(factory, ArrApplicationKind.Sonarr);
        string? token = scenario switch { "wrong" => ArrWebhookCredentials.CreateToken(), "missing" => null, _ => instance.WebhookToken };
        if (scenario == "unconfigured")
            await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync(s => s.SonarrInstances[0].WebhookToken = null, default);
        using HttpResponseMessage response = await PostAsync(client, scenario == "unknown" ? UuidV7.Create() : instance.Id,
            token, "not-json", duplicateHeader: scenario == "duplicate-header");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal("", await response.Content.ReadAsStringAsync());
        await AssertNoPendingAsync(factory);
    }

    [Theory]
    [InlineData("Test")]
    [InlineData("Health")]
    [InlineData("HealthRestored")]
    [InlineData("FutureEvent")]
    [InlineData("MovieAdded")]
    public async Task TestHealthUnknownAndWrongKindEventsDoNotRequestSync(string eventType)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        ArrInstanceSettings instance = await SeedAsync(factory, ArrApplicationKind.Sonarr);
        using HttpResponseMessage response = await PostAsync(client, instance.Id, instance.WebhookToken, $$"""{"eventType":"{{eventType}}"}""");
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        await AssertNoPendingAsync(factory);
    }

    [Theory]
    [InlineData("not-json")]
    [InlineData("{}")]
    [InlineData("[]")]
    [InlineData("{\"eventType\":5}")]
    public async Task AuthenticatedMalformedPayloadIsRejectedWithoutQueueing(string body)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        ArrInstanceSettings instance = await SeedAsync(factory, ArrApplicationKind.Sonarr);
        using HttpResponseMessage response = await PostAsync(client, instance.Id, instance.WebhookToken, body);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        await AssertNoPendingAsync(factory);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task BodyLimitIsEnforcedWithAndWithoutContentLength(bool streamed)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        ArrInstanceSettings instance = await SeedAsync(factory, ArrApplicationKind.Sonarr);
        using HttpRequestMessage request = new(HttpMethod.Post, $"/api/integrations/arr-events/{instance.Id}");
        byte[] body = Encoding.UTF8.GetBytes("{\"eventType\":\"Grab\",\"extra\":\"" + new string('x', ArrEventEndpoints.MaximumBodyBytes) + "\"}");
        request.Content = streamed ? new UnknownLengthContent(body) : new ByteArrayContent(body);
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        request.Headers.Add(ArrWebhookCredentials.HeaderName, instance.WebhookToken);
        using HttpResponseMessage response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        await AssertNoPendingAsync(factory);
    }

    [Fact]
    public async Task RateLimitAppliesAcrossArbitraryInstanceIds()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        for (int count = 0; count < 240; count++)
        {
            using HttpResponseMessage response = await PostAsync(client, $"unknown-{count}", null, "{}");
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        }
        using HttpResponseMessage rejected = await PostAsync(client, "another-unknown", null, "{}");
        Assert.Equal(HttpStatusCode.TooManyRequests, rejected.StatusCode);
    }

    [Fact]
    public async Task DuplicateIdsAcrossKindsAreResolvedBySecretAndAmbiguityIsRejected()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        ArrInstanceSettings sonarr = await SeedAsync(factory, ArrApplicationKind.Sonarr);
        ArrInstanceSettings radarr = await SeedAsync(factory, ArrApplicationKind.Radarr, sonarr.Id);
        using HttpResponseMessage response = await PostAsync(client, sonarr.Id, radarr.WebhookToken, """{"eventType":"Grab"}""");
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        factory.FakeTime.Advance(ArrEvents.QuietWindow);
        Assert.Equal(ArrApplicationKind.Radarr, Assert.Single(await factory.Services.GetRequiredService<ArrEvents>().WaitForBatchAsync(default)).Kind);
        Assert.Equal(new ArrInstanceEvent(ArrApplicationKind.Radarr, radarr.Id),
            Assert.Single(factory.Services.GetRequiredService<QueueUpdateSignals>().Take()));

        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync(s => s.RadarrInstances[0].WebhookToken = sonarr.WebhookToken, default);
        using HttpResponseMessage ambiguous = await PostAsync(client, sonarr.Id, sonarr.WebhookToken, """{"eventType":"Grab"}""");
        Assert.Equal(HttpStatusCode.NoContent, ambiguous.StatusCode);
        await AssertNoPendingAsync(factory);
    }

    [Fact]
    public async Task SettingsWritesPreserveServerOwnedCredentialsAndHttpReadsNeverExposeToken()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateClient();
        ArrInstanceSettings instance = await SeedAsync(factory, ArrApplicationKind.Sonarr);
        await SetCsrfAsync(client);
        const string password = "correct-horse-battery-staple";
        using HttpResponseMessage setup = await client.PostAsJsonAsync("/api/auth/setup", new
        { username = "testuser", password, confirmPassword = password });
        Assert.Equal(HttpStatusCode.Created, setup.StatusCode);
        await SetCsrfAsync(client);

        using HttpResponseMessage update = await client.PutAsJsonAsync("/api/settings/sonarr/0", new
        { instance.Id, name = "Renamed", instance.BaseUrl, instance.ApiKey, webhookToken = "attacker", webhookAgentId = 99 });
        Assert.Equal(HttpStatusCode.NoContent, update.StatusCode);
        using HttpResponseMessage fullUpdate = await client.PutAsJsonAsync("/api/settings/", new
        { sonarrInstances = new[] { new { instance.Id, name = "Renamed again", instance.BaseUrl, instance.ApiKey } } });
        Assert.Equal(HttpStatusCode.NoContent, fullUpdate.StatusCode);

        AppSettings stored = await factory.Services.GetRequiredService<ISettingsService>().GetAsync(default);
        ArrInstanceSettings saved = Assert.Single(stored.SonarrInstances);
        Assert.Equal(instance.WebhookToken, saved.WebhookToken);
        Assert.Equal(instance.WebhookCallbackUrl, saved.WebhookCallbackUrl);
        Assert.Equal(instance.WebhookAgentId, saved.WebhookAgentId);
        Assert.Equal("Renamed again", saved.Name);
        string onDisk = await File.ReadAllTextAsync(Path.Combine(factory.ConfigDirectory, "settings.json"));
        Assert.Contains(instance.WebhookToken!, onDisk);

        foreach (string route in new[] { "/api/settings/instances", "/api/settings/" })
        {
            using HttpResponseMessage response = await client.GetAsync(route);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            string json = await response.Content.ReadAsStringAsync();
            Assert.DoesNotContain("webhookToken", json);
            Assert.DoesNotContain(instance.WebhookToken!, json);
        }
    }

    private static async Task<ArrInstanceSettings> SeedAsync(AuthTestAppFactory factory, ArrApplicationKind kind, string? id = null)
    {
        ArrInstanceSettings instance = new()
        {
            Id = id ?? UuidV7.Create(), Name = kind.ToString(), BaseUrl = "http://arr.invalid", ApiKey = "test-key",
            WebhookToken = ArrWebhookCredentials.CreateToken(), WebhookAgentId = 5,
            WebhookCallbackUrl = "http://app/api/integrations/arr-events/test"
        };
        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync(settings =>
        {
            if (kind == ArrApplicationKind.Sonarr) settings.SonarrInstances.Add(instance);
            else settings.RadarrInstances.Add(instance);
        }, default);
        return instance;
    }

    private static Task<HttpResponseMessage> PostAsync(HttpClient client, string id, string? token, string body, bool duplicateHeader = false)
    {
        HttpRequestMessage request = new(HttpMethod.Post, $"/api/integrations/arr-events/{id}")
        { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        if (token is not null)
            request.Headers.Add(ArrWebhookCredentials.HeaderName, duplicateHeader ? [token, "extra"] : new[] { token });
        return SendAndDisposeAsync(client, request);
    }

    private static async Task<HttpResponseMessage> SendAndDisposeAsync(HttpClient client, HttpRequestMessage request)
    {
        using (request) return await client.SendAsync(request);
    }

    private static async Task AssertNoPendingAsync(AuthTestAppFactory factory)
    {
        Assert.Empty(factory.Services.GetRequiredService<QueueUpdateSignals>().Take());
        factory.FakeTime.Advance(ArrEvents.MaximumDelay);
        using CancellationTokenSource cancellation = new();
        Task<IReadOnlyList<ArrInstanceEvent>> waiting = factory.Services.GetRequiredService<ArrEvents>().WaitForBatchAsync(cancellation.Token);
        try { Assert.False(waiting.IsCompleted); }
        finally { await cancellation.CancelAsync(); }
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => waiting);
    }

    private static async Task SetCsrfAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.GetAsync("/api/auth/csrf");
        string cookie = response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", cookie.Split(';')[0]["XSRF-TOKEN=".Length..]);
    }

    private sealed class UnknownLengthContent(byte[] bytes) : HttpContent
    {
        protected override bool TryComputeLength(out long length) { length = 0; return false; }
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) => stream.WriteAsync(bytes).AsTask();
    }
}
