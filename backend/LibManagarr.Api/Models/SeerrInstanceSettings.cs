namespace LibManagarr.Api.Models;

public sealed class SeerrInstanceSettings
{
    public string Id { get; set; } = string.Empty;

    public Guid ConnectionRevision { get; set; }

    public string BaseUrl { get; set; } = string.Empty;

    public string ApiKey { get; set; } = string.Empty;

    public string? WebhookCallbackUrl { get; set; }
    public string? WebhookSecret { get; set; }
    public bool? WebhookConfigured { get; set; }
}
