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
    [InlineData("sonarr", ArrApplicationKind.Sonarr)]
    [InlineData("radarr", ArrApplicationKind.Radarr)]
    public async Task AuthenticatedObservationsEnrichBothLibraryRoutesAndWrongTokenOrTestDoesNotMutate(string name, ArrApplicationKind kind)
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
            episodes = new[] { new { id = 10 } }, downloadId = "job", movieFile = new { id = 2 }, episodeFile = new { id = 2 } });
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
        await Deliver("Download", secret);
        await CsrfAsync(client);
        using HttpResponseMessage batch = await client.PostAsJsonAsync($"/api/{name}/instances/library",
            new { sonarrInstanceFilter = new[] { "__all__" }, radarrInstanceFilter = new[] { "__all__" } });
        Assert.Equal(HttpStatusCode.OK, batch.StatusCode);
        using JsonDocument complete = JsonDocument.Parse(await batch.Content.ReadAsStringAsync());
        Assert.Equal("completed", complete.RootElement.GetProperty("instances")[0].GetProperty("rows")[0]
            .GetProperty("downloadActivity").GetProperty("state").GetString());
        await CsrfAsync(client);
        using HttpResponseMessage removed = await client.DeleteAsync($"/api/settings/{name}/0");
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        var stored = await factory.Services.GetRequiredService<SqliteDownloadStore>().UpdateAsync(kind, id, rows => rows.Count,
            factory.FakeTime.GetUtcNow(), default);
        Assert.Equal(0, stored);
    }

    private static async Task CsrfAsync(HttpClient client)
    {
        using HttpResponseMessage response = await client.GetAsync("/api/auth/csrf");
        string cookie = response.Headers.GetValues("Set-Cookie").Single(value => value.StartsWith("XSRF-TOKEN=", StringComparison.Ordinal));
        client.DefaultRequestHeaders.Remove("X-XSRF-TOKEN");
        client.DefaultRequestHeaders.Add("X-XSRF-TOKEN", cookie.Split(';')[0]["XSRF-TOKEN=".Length..]);
    }
}
