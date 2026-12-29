using System.Net;
using System.Net.Http.Json;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Services;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace LibManagarr.Api.Tests.Endpoints;

[Collection("auth-host")]
public sealed class SettingsApiKeyTests
{
    [Theory]
    [InlineData("Sonarr", "sonarr/0")]
    [InlineData("Radarr", "radarr/0")]
    [InlineData("Seerr", "seerr")]
    public async Task KeyIsWriteOnlyAndBoundToTheSavedConnection(string kind, string route)
    {
        using AuthTestAppFactory original = new();
        var probe = new KeyProbe();
        using HttpClient remote = new(probe);
        using var factory = original.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.AddSingleton(new SonarrClient(remote));
            services.AddSingleton(new RadarrClient(remote));
            services.AddSingleton(new SeerrClient(remote));
        }));
        using var client = factory.CreateClient();
        await CsrfAsync(client);
        const string password = "correct-horse-battery-staple";
        using var setup = await client.PostAsJsonAsync("/api/auth/setup", new { username = "testuser", password, confirmPassword = password });
        Assert.Equal(HttpStatusCode.Created, setup.StatusCode);
        await CsrfAsync(client);

        string path = "/api/settings/" + route;
        string id = UuidV7.Create();
        const string baseUrl = "https://example.invalid";
        var instance = new { id, name = "Renamed", baseUrl };
        var first = new { id, name = "Original", baseUrl, apiKey = "private-key" };
        Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync(path, first)).StatusCode);
        foreach (string endpoint in new[] { "/api/settings", kind == "Seerr" ? path : "/api/settings/instances" })
        {
            string body = await client.GetStringAsync(endpoint);
            Assert.Contains(id, body);
            Assert.DoesNotContain("private-key", body);
            Assert.DoesNotContain("apiKey", body);
        }

        const string test = "/api/settings/test-connection";
        foreach (var invalid in new[] { instance with { baseUrl = "https://other.invalid" }, instance with { id = UuidV7.Create() } })
        {
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync(path, invalid)).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync(test, new { kind, instance = invalid })).StatusCode);
        }
        Assert.Empty(probe.Keys);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync(path, instance)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync(test, new { kind, instance })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PutAsJsonAsync(path, first with { apiKey = "replacement" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync(test, new { kind, instance })).StatusCode);
        Assert.Equal(["private-key", "replacement"], probe.Keys);
    }

    private sealed class KeyProbe : HttpMessageHandler
    {
        public List<string> Keys { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Keys.Add(request.Headers.GetValues("X-Api-Key").Single());
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(Array.Empty<object>()) });
        }
    }

    private static async Task CsrfAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.GetAsync("/api/auth/csrf");
        string cookie = response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", cookie.Split(';')[0]["XSRF-TOKEN=".Length..]);
    }
}
