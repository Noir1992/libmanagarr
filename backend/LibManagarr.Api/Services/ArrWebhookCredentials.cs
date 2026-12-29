using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Serialization.Metadata;
using LibManagarr.Api.Models;
using Microsoft.AspNetCore.WebUtilities;

namespace LibManagarr.Api.Services;

/// <summary>Marks the one endpoint authenticated by ARR's per-instance secret instead of a session.</summary>
public sealed class ArrWebhookAuthenticationMetadata
{
    public static ArrWebhookAuthenticationMetadata Instance { get; } = new();
    private ArrWebhookAuthenticationMetadata() { /* Only the ARR receive endpoint uses this marker. */ }
}

public static class ArrWebhookCredentials
{
    public const string HeaderName = "X-LibManagarr-Token";

    public static string CreateToken() => WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));

    public static bool Matches(string? expected, string? supplied)
    {
        if (expected?.Length != 43 || supplied?.Length != 43) return false;
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(supplied));
    }

    public static void Preserve(ArrInstanceSettings instance, IEnumerable<ArrInstanceSettings> previous)
    {
        ArrInstanceSettings? stored = previous.FirstOrDefault(value =>
            string.Equals(value.Id.Trim(), instance.Id?.Trim(), StringComparison.OrdinalIgnoreCase));
        if (stored is not null && string.IsNullOrWhiteSpace(instance.ApiKey)
            && stored.BaseUrl == instance.BaseUrl?.Trim().TrimEnd('/'))
            instance.ApiKey = stored.ApiKey;
        instance.WebhookToken = stored?.WebhookToken;
        instance.WebhookCallbackUrl = stored?.WebhookCallbackUrl;
        instance.WebhookAgentId = stored?.WebhookAgentId;
        instance.WebhookVerifiedAt = stored?.WebhookVerifiedAt;
        instance.WebhookApplicationOrigin = stored?.WebhookApplicationOrigin;
    }

    // Applied to HTTP serialization only. Settings files and encrypted backups retain the secret.
    public static void HideToken(JsonTypeInfo type)
    {
        if (type.Type != typeof(ArrInstanceSettings)) return;
        foreach (JsonPropertyInfo property in type.Properties.Where(property =>
            property.Name.Equals(nameof(ArrInstanceSettings.WebhookToken), StringComparison.OrdinalIgnoreCase) ||
            property.Name.Equals(nameof(ArrInstanceSettings.ApiKey), StringComparison.OrdinalIgnoreCase)))
            property.ShouldSerialize = static (_, _) => false;
    }
}
