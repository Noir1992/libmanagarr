using System.Text.Json.Nodes;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record SeerrWebhookStatus(bool Configured, bool ForeignConfiguration, string? CallbackUrl, bool Reachable, bool HasWebhook = false);
public sealed record ConfigureSeerrWebhookRequest(string CallbackUrl);

public sealed class SeerrWebhookService(ISettingsService settings, SeerrClient client, RequestUpdateSignals signals)
{
    public const int EventMask = 4318;
    public const string Payload = "{\"notification_type\":\"{{notification_type}}\"}";

    public async Task<SeerrWebhookStatus> GetAsync(CancellationToken token)
    {
        using IDisposable lease = await settings.BeginUpdateAsync(token);
        AppSettings current = await settings.GetAsync(token);
        SeerrInstanceSettings instance = RequireInstance(current);
        try
        {
            JsonObject remote = await client.GetWebhookAsync(instance, token);
            bool configured = IsConfigured(remote, instance);
            if (instance.WebhookConfigured != configured)
            {
                instance.WebhookConfigured = configured;
                await settings.SaveAsync(current, token);
                signals.Request();
            }
            return Status(remote, instance);
        }
        catch (Exception error) when (error is HttpRequestException or System.Text.Json.JsonException || error is OperationCanceledException && !token.IsCancellationRequested)
        {
            return new(instance.WebhookConfigured == true, false, instance.WebhookCallbackUrl, false);
        }
    }

    public async Task<SeerrWebhookStatus> ConfigureAsync(string callbackUrl, CancellationToken token, Guid? expectedRevision = null)
    {
        if (!Uri.TryCreate(callbackUrl, UriKind.Absolute, out Uri? callback) || callback.Scheme is not ("http" or "https")
            || !string.IsNullOrEmpty(callback.UserInfo) || !string.IsNullOrEmpty(callback.Fragment))
            throw new ApiProblemException(400, "Invalid callback URL", "Use an absolute HTTP(S) URL reachable from Seerr.");

        using IDisposable lease = await settings.BeginUpdateAsync(token);
        AppSettings current = await settings.GetAsync(token);
        SeerrInstanceSettings instance = RequireInstance(current);
        WebhookTarget.CheckRevision(expectedRevision, instance.ConnectionRevision);
        JsonObject remote = await client.GetWebhookAsync(instance, token);
        instance.WebhookSecret ??= ArrWebhookCredentials.CreateToken();
        instance.WebhookCallbackUrl = callback.AbsoluteUri;
        JsonObject options = remote["options"] as JsonObject ?? new JsonObject();
        if (remote["options"] is not JsonObject) remote["options"] = options;
        remote["enabled"] = true;
        remote["types"] = EventMask;
        options["webhookUrl"] = instance.WebhookCallbackUrl;
        options["authHeader"] = instance.WebhookSecret;
        options["jsonPayload"] = Payload;
        // Persist credentials before enabling delivery. Even a failed response may have applied the write.
        instance.WebhookConfigured = null;
        await settings.SaveAsync(current, token);
        signals.SettingsChanged();
        await client.SaveWebhookAsync(instance, remote, token);
        JsonObject confirmed = await client.GetWebhookAsync(instance, token);
        instance.WebhookConfigured = IsConfigured(confirmed, instance);
        await settings.SaveAsync(current, token);
        signals.Request();
        return Status(confirmed, instance);
    }

    public async Task DeleteAsync(CancellationToken token, Guid? expectedRevision = null)
    {
        using IDisposable lease = await settings.BeginUpdateAsync(token);
        AppSettings current = await settings.GetAsync(token);
        SeerrInstanceSettings instance = RequireInstance(current);
        WebhookTarget.CheckRevision(expectedRevision, instance.ConnectionRevision);
        JsonObject remote = await client.GetWebhookAsync(instance, token);
        if (IsOwned(remote, instance))
        {
            remote["enabled"] = false;
            remote["options"]!["webhookUrl"] = string.Empty;
            remote["options"]!["authHeader"] = string.Empty;
            remote["options"]!["jsonPayload"] = SeerrWebhookDefaults.Payload;
            await client.SaveWebhookAsync(instance, remote, token);
            remote = await client.GetWebhookAsync(instance, token);
            if (remote["enabled"]?.GetValue<bool>() != false
                || !string.IsNullOrEmpty(remote["options"]?["webhookUrl"]?.GetValue<string>())
                || !string.IsNullOrEmpty(remote["options"]?["authHeader"]?.GetValue<string>())
                || !HasDefaultPayload(remote))
                throw new ApiProblemException(502, "Webhook removal was not confirmed", "Seerr did not confirm clearing the webhook URL and authentication header and restoring the default payload.");
        }
        instance.WebhookConfigured = false;
        instance.WebhookCallbackUrl = null;
        instance.WebhookSecret = null;
        await settings.SaveAsync(current, token);
        signals.SettingsChanged();
    }

    private static SeerrInstanceSettings RequireInstance(AppSettings current) => current.Seerr
        ?? throw new ApiProblemException(409, "Seerr is not configured", "Configure Seerr first.");

    private static bool HasDefaultPayload(JsonObject remote)
    {
        if (remote["options"]?["jsonPayload"] is not JsonValue payload || !payload.TryGetValue<string>(out string? json)) return false;
        try { return JsonNode.DeepEquals(JsonNode.Parse(json), JsonNode.Parse(SeerrWebhookDefaults.Payload)); }
        catch (System.Text.Json.JsonException) { return false; }
    }

    public static bool IsOwned(JsonObject remote, SeerrInstanceSettings instance) =>
        !string.IsNullOrEmpty(instance.WebhookCallbackUrl)
        && remote["options"]?["webhookUrl"]?.GetValue<string>() == instance.WebhookCallbackUrl
        && ArrWebhookCredentials.Matches(instance.WebhookSecret, remote["options"]?["authHeader"]?.GetValue<string>());

    private static bool IsConfigured(JsonObject remote, SeerrInstanceSettings instance) =>
        IsOwned(remote, instance) && remote["enabled"]?.GetValue<bool>() == true
        && remote["types"]?.GetValue<int>() == EventMask;

    private static SeerrWebhookStatus Status(JsonObject remote, SeerrInstanceSettings instance) =>
        new(IsConfigured(remote, instance), !IsOwned(remote, instance)
            && !string.IsNullOrWhiteSpace(remote["options"]?["webhookUrl"]?.GetValue<string>()), instance.WebhookCallbackUrl, true, IsOwned(remote, instance));
}
