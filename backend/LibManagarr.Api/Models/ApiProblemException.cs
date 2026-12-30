namespace LibManagarr.Api.Models;

public sealed class ApiProblemException(
    int statusCode,
    string title,
    string detail,
    WebhookIssueReason? webhookReason = null) : Exception(detail)
{
    public WebhookIssueReason? WebhookReason { get; } = webhookReason;

    public int StatusCode { get; } = statusCode;

    public string Title { get; } = title;

    public string Detail { get; } = detail;
}
