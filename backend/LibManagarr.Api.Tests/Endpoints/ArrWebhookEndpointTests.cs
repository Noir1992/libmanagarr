using System.Net;
using System.Net.Http.Json;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace LibManagarr.Api.Tests.Endpoints;

[Collection("auth-host")]
public sealed class ArrWebhookEndpointTests
{
    [Theory]
    [InlineData("sonarr")]
    [InlineData("radarr")]
    public async Task LowercaseKindIsAcceptedAndMutationsStillRequireCsrf(string kind)
    {
        using AuthTestAppFactory original = new();
        using var factory = original.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.AddSingleton(new ArrNotificationClient(new HttpClient(new EmptyNotifications())))));
        using HttpClient client = factory.CreateClient();
        string id = UuidV7.Create();
        await factory.Services.GetRequiredService<ISettingsService>().UpdateAsync(settings =>
        {
            (kind == "sonarr" ? settings.SonarrInstances : settings.RadarrInstances).Add(new()
            { Id = id, Name = "ARR", BaseUrl = "http://arr.invalid", ApiKey = "test-key" });
        }, default);
        string route = $"/api/settings/{kind}/{id}/webhook";
        using HttpResponseMessage anonymous = await client.GetAsync(route);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        await CsrfAsync(client);
        const string password = "correct-horse-battery-staple";
        using HttpResponseMessage setup = await client.PostAsJsonAsync("/api/auth/setup", new
        { username = "testuser", password, confirmPassword = password });
        Assert.Equal(HttpStatusCode.Created, setup.StatusCode);
        using HttpResponseMessage status = await client.GetAsync(route);
        Assert.Equal(HttpStatusCode.OK, status.StatusCode);
        ArrWebhookStatus? state = await status.Content.ReadFromJsonAsync<ArrWebhookStatus>();
        Assert.NotNull(state);
        Assert.True(state.Reachable);
        Assert.False(state.Configured);
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        using HttpResponseMessage noCsrf = await client.PostAsJsonAsync(route, new { callbackBaseUrl = "http://app" });
        Assert.Equal(HttpStatusCode.BadRequest, noCsrf.StatusCode);
        Assert.Contains("invalid_request_verification_token", await noCsrf.Content.ReadAsStringAsync());
        await CsrfAsync(client);
        using HttpResponseMessage invalid = await client.PostAsJsonAsync(route, new { callbackBaseUrl = "file:///tmp/app" });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("Invalid callback address", await invalid.Content.ReadAsStringAsync());
    }

    private static async Task CsrfAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.GetAsync("/api/auth/csrf");
        string cookie = response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", cookie.Split(';')[0]["XSRF-TOKEN=".Length..]);
    }

    private sealed class EmptyNotifications : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("[]") });
    }
}
