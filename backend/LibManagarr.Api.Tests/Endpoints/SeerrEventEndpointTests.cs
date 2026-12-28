using System.Net;
using System.Text;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.DependencyInjection;

namespace LibManagarr.Api.Tests.Endpoints;

[Collection("auth-host")]
public sealed class SeerrEventEndpointTests
{
    [Theory]
    [InlineData("MEDIA_PENDING", true)]
    [InlineData("MEDIA_APPROVED", true)]
    [InlineData("MEDIA_AVAILABLE", true)]
    [InlineData("MEDIA_FAILED", true)]
    [InlineData("MEDIA_DECLINED", true)]
    [InlineData("MEDIA_AUTO_APPROVED", true)]
    [InlineData("MEDIA_AUTO_REQUESTED", true)]
    [InlineData("TEST_NOTIFICATION", false)]
    [InlineData("FUTURE_EVENT", false)]
    public async Task TokenAuthenticatesWithoutCookieOrCsrfAndOnlyKnownEventsQueue(string eventType, bool queues)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        string secret = await Seed(factory);
        RequestUpdateSignals signals = factory.Services.GetRequiredService<RequestUpdateSignals>();
        while (signals.Reader.TryRead(out _)) { }
        using HttpRequestMessage request = new(HttpMethod.Post, "/api/seerr/events")
        { Content = new StringContent($$"""{"notification_type":"{{eventType}}"}""", Encoding.UTF8, "application/json") };
        request.Headers.Add("Authorization", secret);
        using var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        Assert.Equal(queues, signals.Reader.TryRead(out _));
        using var csrf = await client.PutAsync("/api/settings/seerr/webhook", new StringContent("{}", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.Unauthorized, csrf.StatusCode);
        using var login = await client.PostAsync("/api/auth/login", new StringContent("{}", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, login.StatusCode);
        Assert.Contains("verification token", await login.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task AuthenticatedSeerrTestConfirmsThePendingChallenge()
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        string secret = await Seed(factory);
        var operations = factory.Services.GetRequiredService<ArrWebhookOperations>();
        var id = (await factory.Services.GetRequiredService<ISettingsService>().GetSnapshotAsync(default)).Seerr!.Id;
        await operations.VerifyAsync(ArrApplicationKind.Seerr, id, "attempt", async () =>
        {
            using HttpRequestMessage request = new(HttpMethod.Post, "/api/seerr/events")
            { Content = new StringContent("""{"notification_type":"TEST_NOTIFICATION","verification":"attempt"}""", Encoding.UTF8, "application/json") };
            request.Headers.Add("Authorization", secret);
            using var response = await client.SendAsync(request);
            Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        }, TimeProvider.System, default);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("wrong")]
    public async Task MissingOrWrongSecretReturns404AndDoesNotSignal(string? supplied)
    {
        using AuthTestAppFactory factory = new();
        using HttpClient client = factory.CreateCookielessClient();
        await Seed(factory);
        var signals = factory.Services.GetRequiredService<RequestUpdateSignals>();
        while (signals.Reader.TryRead(out _)) { }
        using HttpRequestMessage request = new(HttpMethod.Post, "/api/seerr/events")
        { Content = new StringContent("{\"notification_type\":\"MEDIA_PENDING\"}", Encoding.UTF8, "application/json") };
        if (supplied is not null) request.Headers.Add("Authorization", supplied);
        using var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.False(signals.Reader.TryRead(out _));
    }

    private static async Task<string> Seed(AuthTestAppFactory factory)
    {
        string secret = ArrWebhookCredentials.CreateToken();
        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync(s => s.Seerr = new SeerrInstanceSettings
        { BaseUrl = "http://seerr", ApiKey = "key", WebhookSecret = secret }, default);
        return secret;
    }
}
