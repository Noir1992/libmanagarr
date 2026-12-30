namespace LibManagarr.Api.Models;

public enum WebhookIssueReason
{
    InstanceUnreachable,
    RequestRejected,
    CallbackNotReceived,
    WebhookMissing,
    ConfigurationMismatch
}

public sealed record WebhookIssue(ArrApplicationKind Kind, string InstanceId, WebhookIssueReason Reason,
    string? Detail, DateTimeOffset FirstDetectedAt, DateTimeOffset LastCheckedAt);
