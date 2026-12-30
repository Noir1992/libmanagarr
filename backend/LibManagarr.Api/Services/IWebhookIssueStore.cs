using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public interface IWebhookIssueStore
{
    Task<IReadOnlyList<WebhookIssue>> GetAllAsync(CancellationToken token);
    Task SaveAsync(WebhookIssue issue, CancellationToken token);
    Task DeleteAsync(ArrApplicationKind kind, string instanceId, CancellationToken token);
}
