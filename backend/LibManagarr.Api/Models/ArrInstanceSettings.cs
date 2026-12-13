namespace LibManagarr.Api.Models;

public sealed class ArrInstanceSettings
{
    public string Id { get; set; } = string.Empty;

    public string Name { get; set; } = string.Empty;

    public string BaseUrl { get; set; } = string.Empty;

    public string ApiKey { get; set; } = string.Empty;

    public string? WebhookToken { get; set; }

    public string? WebhookCallbackUrl { get; set; }

    public int? WebhookAgentId { get; set; }

    public DateTimeOffset? WebhookVerifiedAt { get; set; }
    public string? WebhookApplicationOrigin { get; set; }
}
