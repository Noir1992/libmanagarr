using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record JellyfinHookStatus(bool Configured, string? CallbackBaseUrl);
public sealed record JellyfinHookRequest(string CallbackBaseUrl);

public sealed class JellyfinWebhookService(HttpClient http, PlaybackStore store)
{
    private const string Template = """{"event":"{{NotificationType}}","user":"{{UserId}}","item":"{{ItemId}}"}""";
    private static readonly JsonNodeOptions Options = new() { PropertyNameCaseInsensitive = true };
    private static readonly Guid WebhookPlugin = new("71552A5A-5C5C-4350-A2AE-EBE451A30173");
    private sealed record Plugin(string Id, string? Status);
    private static readonly string[] Notifications = ["PlaybackStart", "PlaybackStop", "UserDataSaved"];
    private static readonly string EncodedTemplate = Convert.ToBase64String(Encoding.UTF8.GetBytes(Template));

    private async Task<HttpResponseMessage> SendAsync(MediaServer server, string path, JsonObject? content, CancellationToken token)
    {
        using var request = new HttpRequestMessage(content == null ? HttpMethod.Get : HttpMethod.Post, $"{server.BaseUrl}/{path}");
        request.Headers.Authorization = new("MediaBrowser", $"Token=\"{server.ApiKey}\"");
        if (content != null) request.Content = JsonContent.Create(content);
        var response = await http.SendAsync(request, token);
        if (response.IsSuccessStatusCode) return response;
        var status = response.StatusCode;
        response.Dispose();
        throw new ApiProblemException(status is HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized ? 403 : 502,
            "Jellyfin webhook", "Cannot access the plugin settings.");
    }

    private async Task<(string Path, JsonObject Config, JsonArray Hooks)> ReadAsync(MediaServer server, CancellationToken token)
    {
        using var list = await SendAsync(server, "Plugins", null, token);
        var plugins = await list.Content.ReadFromJsonAsync<Plugin[]>(token);
        if (plugins?.Any(p => Guid.TryParse(p.Id, out var id) && id == WebhookPlugin && p.Status is null or "Active") != true)
            throw new ApiProblemException(424, "Webhook plugin missing", "Install and enable the Jellyfin Webhook plugin.");
        string path = $"Plugins/{WebhookPlugin}/Configuration";
        using var response = await SendAsync(server, path, null, token);
        var config = JsonNode.Parse(await response.Content.ReadAsStringAsync(token), Options) as JsonObject;
        if (config?["GenericOptions"] is not JsonArray hooks) throw Conflict();
        return (path, config, hooks);
    }

    private static ApiProblemException Conflict() =>
        new(409, "Webhook conflict", "Check the Webhook plugin version and the existing destination.");

    private static string DestinationName(MediaServer server) => $"LibManagarr ({server.Id})";
    private static string Callback(MediaServer server, string url) => $"{url}/api/playback/events/{server.Id}";

    private static JsonObject? Owned(JsonArray hooks, MediaServer server)
    {
        var matches = hooks.OfType<JsonObject>().Where(h => h["WebhookName"]?.ToString() == DestinationName(server)).ToArray();
        if (matches.Length == 0) return null;
        if (matches.Length != 1 || matches[0]["Headers"] is not JsonArray headers ||
            !headers.Any(h => h?["Key"]?.ToString() == ArrWebhookCredentials.HeaderName &&
                ArrWebhookCredentials.Matches(server.WebhookSecret, h?["Value"]?.ToString()))) throw Conflict();
        return matches[0];
    }

    private static JsonObject Destination(MediaServer server) => new()
    {
        ["WebhookName"] = DestinationName(server),
        ["WebhookUri"] = Callback(server, server.CallbackBaseUrl!),
        ["EnableWebhook"] = true, ["EnableMovies"] = true, ["EnableEpisodes"] = true,
        ["NotificationTypes"] = JsonSerializer.SerializeToNode(Notifications),
        ["Template"] = EncodedTemplate,
        ["Headers"] = new JsonArray(
            new JsonObject { ["Key"] = ArrWebhookCredentials.HeaderName, ["Value"] = server.WebhookSecret },
            new JsonObject { ["Key"] = "Content-Type", ["Value"] = "application/json" })
    };

    private static bool Configured(JsonObject? hook, MediaServer server) =>
        hook != null && server.CallbackBaseUrl != null &&
        hook["WebhookUri"]?.ToString() == Callback(server, server.CallbackBaseUrl) &&
        hook["EnableWebhook"]?.GetValue<bool>() == true &&
        hook["EnableMovies"]?.GetValue<bool>() == true && hook["EnableEpisodes"]?.GetValue<bool>() == true &&
        hook["Template"]?.ToString() == EncodedTemplate &&
        hook["NotificationTypes"] is JsonArray types && Notifications.All(type => types.Any(n => n?.ToString() == type));

    private MediaServer Find(string id) => store.Servers.FirstOrDefault(s => s.Id == id)
        ?? throw new ApiProblemException(404, "Unknown server", "Reload connections.");

    public async Task<JellyfinHookStatus> GetAsync(string id, CancellationToken token)
    {
        var server = Find(id);
        var (_, _, hooks) = await ReadAsync(server, token);
        return new(Configured(Owned(hooks, server), server), server.CallbackBaseUrl);
    }

    public async Task<JellyfinHookStatus> UpdateAsync(string id, JellyfinHookRequest? input, CancellationToken token)
    {
        await store.Sync.WaitAsync(token);
        try
        {
            var before = store.Servers;
            var server = Find(id);
            string? url = null;
            if (input != null)
            {
                if (!Uri.TryCreate(input.CallbackBaseUrl?.Trim(), UriKind.Absolute, out var uri)
                    || uri.Scheme is not ("http" or "https") || uri.UserInfo.Length + uri.Fragment.Length + uri.Query.Length != 0)
                    throw new ApiProblemException(400, "Invalid callback address", "Provide a HTTP(S) base address.");
                url = uri.AbsoluteUri.TrimEnd('/');
            }
            var (path, config, hooks) = await ReadAsync(server, token);
            var existing = Owned(hooks, server);
            if (input != null && url == server.CallbackBaseUrl && Configured(existing, server))
                return new(true, url);

            var updated = server with { CallbackBaseUrl = url,
                WebhookSecret = input == null ? null : ArrWebhookCredentials.CreateToken() };
            var original = config.DeepClone().AsObject();
            if (existing != null) hooks.Remove(existing);
            if (input != null) hooks.Add(Destination(updated));
            if (existing != null || input != null)
            {
                using var saved = await SendAsync(server, path, config, token);
                // TODO: Test the webhook delivery like for Arr and Seerr once the Jellyfin Webhook plugin supports a test.
                // https://github.com/jellyfin/jellyfin-plugin-webhook/issues/29
                try
                {
                    var (_, _, check) = await ReadAsync(server, token);
                    if (input == null ? Owned(check, server) != null : !Configured(Owned(check, updated), updated)) throw Conflict();
                    await PersistAsync(before, updated, token);
                }
                catch
                {
                    // Undo our own change only if the remote configuration has not been edited since.
                    var (_, current, _) = await ReadAsync(server, CancellationToken.None);
                    if (JsonNode.DeepEquals(current, config))
                    {
                        using var restored = await SendAsync(server, path, original, CancellationToken.None);
                    }
                    throw;
                }
            }
            else await PersistAsync(before, updated, token);
            return new(input != null, url);
        }
        finally { store.Sync.Release(); }
    }

    private Task PersistAsync(MediaServer[] before, MediaServer server, CancellationToken token)
        => store.SaveAsync(before, before.Select(s => s.Id == server.Id ? server : s).ToArray(), store.Users, null, token);
}
