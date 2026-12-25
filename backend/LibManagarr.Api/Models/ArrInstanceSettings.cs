namespace LibManagarr.Api.Models;

public sealed class ArrInstanceSettings
{
    public string Id { get; set; } = string.Empty;

    // Server-owned, persisted across restarts and rotated when the connection changes.
    public Guid SnapshotSourceId { get; set; }

    // Set only by the scoped Sonarr endpoint after an explicit same-server confirmation.
    internal Guid? ConfirmedRotationSource { get; set; }

    // Older settings omit this field. Only that original connection can resume untagged sync cursors.
    [System.Text.Json.Serialization.JsonInclude]
    internal bool CanResumeLegacySnapshot { get; set; } = true;

    internal bool CanResume(IInstanceSnapshot snapshot) =>
        snapshot.InstanceId == Id && CanResumeSource(snapshot.SourceId);

    internal bool CanResumeSource(Guid? sourceId) =>
        sourceId.HasValue ? sourceId == SnapshotSourceId : CanResumeLegacySnapshot;

    public string Name { get; set; } = string.Empty;

    public string BaseUrl { get; set; } = string.Empty;

    public string ApiKey { get; set; } = string.Empty;

    public string? WebhookToken { get; set; }

    public string? WebhookCallbackUrl { get; set; }

    public int? WebhookAgentId { get; set; }

    public DateTimeOffset? WebhookVerifiedAt { get; set; }
    public string? WebhookApplicationOrigin { get; set; }
}
