using System.Text.Json.Nodes;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record SeerrWebhookStatus(bool Configured, bool ForeignConfiguration, string? CallbackUrl, bool Reachable, bool HasWebhook = false);
public sealed record ConfigureSeerrWebhookRequest(string CallbackUrl);

public sealed class SeerrWebhookService(ISettingsService settings, SeerrClient client, RequestUpdateSignals signals, ArrWebhookOperations operations, WebhookCheck check)
{
    private static readonly Dictionary<int, string> Events = new()
    {
        [2] = "MEDIA_PENDING", [4] = "MEDIA_APPROVED", [8] = "MEDIA_AVAILABLE", [16] = "MEDIA_FAILED",
        [32] = "TEST_NOTIFICATION", [64] = "MEDIA_DECLINED", [128] = "MEDIA_AUTO_APPROVED",
        [256] = "ISSUE_CREATED", [512] = "ISSUE_COMMENT", [1024] = "ISSUE_RESOLVED", [2048] = "ISSUE_REOPENED",
        [4096] = "MEDIA_AUTO_REQUESTED"
    };
    public const int EventMask = 2 | 4 | 8 | 16 | 64 | 128 | 4096;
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

    public async Task<SeerrWebhookStatus> ConfigureAsync(string callbackUrl, CancellationToken token)
    {
        if (!Uri.TryCreate(callbackUrl, UriKind.Absolute, out Uri? callback) || callback.Scheme is not ("http" or "https")
            || callback.UserInfo.Length != 0 || callback.Fragment.Length != 0 || callback.Query.Length != 0)
            throw new ApiProblemException(400, "Invalid callback URL", "Use an absolute HTTP(S) URL reachable from Seerr.");

        using IDisposable lease = await settings.BeginUpdateAsync(token);
        AppSettings current = await settings.GetAsync(token);
        SeerrInstanceSettings instance = RequireInstance(current);
        JsonObject remote = await client.GetWebhookAsync(instance, token);
        bool unchanged = IsConfigured(remote, instance) && instance.WebhookCallbackUrl == callback.AbsoluteUri;
        if (instance.WebhookSecret is null)
        {
            // The receiver authenticates the test before Seerr saves the configuration.
            instance.WebhookSecret = ArrWebhookCredentials.CreateToken();
            await settings.SaveAsync(current, token);
        }

        JsonObject options = remote["options"] as JsonObject ?? new JsonObject();
        if (remote["options"] is not JsonObject) remote["options"] = options;
        remote["enabled"] = true;
        remote["types"] = EventMask;
        options["webhookUrl"] = callback.AbsoluteUri;
        options["authHeader"] = instance.WebhookSecret;
        await VerifyDeliveryAsync(instance, remote, token);

        if (!unchanged)
        {
            options["jsonPayload"] = Payload;
            instance.WebhookCallbackUrl = callback.AbsoluteUri;
            instance.WebhookConfigured = null;
            await settings.SaveAsync(current, token);
            await client.SaveWebhookAsync(instance, remote, token);
            remote = await client.GetWebhookAsync(instance, token);
        }
        instance.WebhookConfigured = IsConfigured(remote, instance);
        await settings.SaveAsync(current, token);
        if (instance.WebhookConfigured == true) await check.ClearAsync(ArrApplicationKind.Seerr, instance.Id, token);
        signals.Request();
        return Status(remote, instance);
    }

    public async Task CheckAsync(CancellationToken token)
    {
        using IDisposable lease = await settings.BeginUpdateAsync(token);
        var instance = (await settings.GetSnapshotAsync(token)).Seerr;
        if (string.IsNullOrEmpty(instance?.WebhookCallbackUrl)) return;
        await check.RunAsync(ArrApplicationKind.Seerr, instance.Id, "Seerr", async () =>
        {
            var remote = await client.GetWebhookAsync(instance, token);
            if (remote["enabled"]?.GetValue<bool>() != true) return new(WebhookIssueReason.WebhookMissing, "Disabled");
            var failure = WebhookCheckFailure.Configuration(ConfigurationDifferences(remote, instance));
            if (failure is not null) return failure;
            await VerifyDeliveryAsync(instance, remote, token);
            return null;
        }, token);
    }

    private async Task VerifyDeliveryAsync(SeerrInstanceSettings instance, JsonObject remote, CancellationToken token)
    {
        var test = remote.DeepClone().AsObject();
        string challenge = Guid.NewGuid().ToString("N");
        test["options"]!["jsonPayload"] = new JsonObject
        {
            ["notification_type"] = "{{notification_type}}",
            ["verification"] = challenge
        }.ToJsonString();
        try
        {
            await operations.VerifyAsync(ArrApplicationKind.Seerr, instance.Id, challenge,
                () => client.TestWebhookAsync(instance, test, token), TimeProvider.System, token);
        }
        catch (HttpRequestException error) when (error.StatusCode is not null)
        {
            throw new ApiProblemException(502, "Seerr webhook test failed",
                $"Seerr returned HTTP {(int)error.StatusCode} during the webhook test. " +
                "The Webhook Base URL must point to LibManagarr. Check that the proxy forwards POST /api/seerr/events and the Authorization header without a login redirect.", WebhookIssueReason.RequestRejected);
        }
        catch (HttpRequestException)
        {
            throw new ApiProblemException(502, "Seerr unavailable", "LibManagarr could not reach Seerr to send the test notification.", WebhookIssueReason.InstanceUnreachable);
        }
        catch (OperationCanceledException) when (!token.IsCancellationRequested)
        {
            throw new ApiProblemException(504, "Seerr webhook test timed out", "Seerr did not respond in time to the webhook test.", WebhookIssueReason.InstanceUnreachable);
        }
    }

    public async Task DeleteAsync(CancellationToken token)
    {
        using IDisposable lease = await settings.BeginUpdateAsync(token);
        AppSettings current = await settings.GetAsync(token);
        SeerrInstanceSettings instance = RequireInstance(current);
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
                || !HasPayload(remote, SeerrWebhookDefaults.Payload))
                throw new ApiProblemException(502, "Webhook removal was not confirmed", "Seerr did not confirm clearing the webhook URL and authentication header and restoring the default payload.");
        }
        instance.WebhookConfigured = false;
        instance.WebhookCallbackUrl = null;
        instance.WebhookSecret = null;
        await settings.SaveAsync(current, token);
        await check.ClearAsync(ArrApplicationKind.Seerr, instance.Id, token);
        signals.SettingsChanged();
    }

    private static SeerrInstanceSettings RequireInstance(AppSettings current) => current.Seerr
        ?? throw new ApiProblemException(409, "Seerr is not configured", "Configure Seerr first.");

    private static bool HasPayload(JsonObject remote, string expected)
    {
        if (remote["options"]?["jsonPayload"] is not JsonValue payload || !payload.TryGetValue<string>(out string? json)) return false;
        try { return JsonNode.DeepEquals(JsonNode.Parse(json), JsonNode.Parse(expected)); }
        catch (System.Text.Json.JsonException) { return false; }
    }

    private static IEnumerable<string> IdentityDifferences(JsonObject remote, SeerrInstanceSettings instance)
    {
        if (string.IsNullOrEmpty(instance.WebhookCallbackUrl) || remote["options"]?["webhookUrl"]?.GetValue<string>() != instance.WebhookCallbackUrl)
            yield return "CallbackUrl";
        if (!ArrWebhookCredentials.Matches(instance.WebhookSecret, remote["options"]?["authHeader"]?.GetValue<string>()))
            yield return "Authentication";
    }

    private static IEnumerable<string> ConfigurationDifferences(JsonObject remote, SeerrInstanceSettings instance)
    {
        foreach (var difference in IdentityDifferences(remote, instance)) yield return difference;
        if (!HasPayload(remote, Payload)) yield return "Payload";
        int changed = (remote["types"]?.GetValue<int>() ?? 0) ^ EventMask;
        foreach (var (bit, name) in Events)
        {
            if ((changed & bit) == 0) continue;
            yield return ((EventMask & bit) != 0 ? "EnableEvent:" : "DisableEvent:") + name;
            changed &= ~bit;
        }
        if (changed != 0) yield return "ExtraEvents";
    }

    public static bool IsOwned(JsonObject remote, SeerrInstanceSettings instance) =>
        !IdentityDifferences(remote, instance).Any();

    private static bool IsConfigured(JsonObject remote, SeerrInstanceSettings instance) =>
        remote["enabled"]?.GetValue<bool>() == true && !ConfigurationDifferences(remote, instance).Any();

    private static SeerrWebhookStatus Status(JsonObject remote, SeerrInstanceSettings instance) =>
        new(IsConfigured(remote, instance), !IsOwned(remote, instance)
            && !string.IsNullOrWhiteSpace(remote["options"]?["webhookUrl"]?.GetValue<string>()), instance.WebhookCallbackUrl, true, IsOwned(remote, instance));
}
