using System.Text.Json.Serialization.Metadata;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class SeerrWebhookAuthenticationMetadata
{
    public static SeerrWebhookAuthenticationMetadata Instance { get; } = new();
    private SeerrWebhookAuthenticationMetadata() { }
}

public static class SeerrWebhookCredentials
{
    public static void HideSecret(JsonTypeInfo type)
    {
        if (type.Type != typeof(SeerrInstanceSettings)) return;
        foreach (JsonPropertyInfo property in type.Properties.Where(property =>
            property.Name.Equals(nameof(SeerrInstanceSettings.WebhookSecret), StringComparison.OrdinalIgnoreCase) ||
            property.Name.Equals(nameof(SeerrInstanceSettings.ApiKey), StringComparison.OrdinalIgnoreCase)))
            property.ShouldSerialize = static (_, _) => false;
    }
}
