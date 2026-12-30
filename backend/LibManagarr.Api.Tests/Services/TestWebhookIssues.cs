using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.Logging.Abstractions;

namespace LibManagarr.Api.Tests.Services;

internal sealed class TestWebhookIssues : IWebhookIssueStore
{
    public bool FailWrites { get; set; }
    public List<WebhookIssue> Items { get; } = [];
    public WebhookCheck Check => new(this, TimeProvider.System, NullLogger<WebhookCheck>.Instance);

    public Task<IReadOnlyList<WebhookIssue>> GetAllAsync(CancellationToken token) =>
        Task.FromResult<IReadOnlyList<WebhookIssue>>(Items.ToArray());

    public async Task SaveAsync(WebhookIssue issue, CancellationToken token)
    {
        if (FailWrites) throw new IOException("Storage unavailable");
        await DeleteAsync(issue.Kind, issue.InstanceId, token);
        Items.Add(issue);
    }

    public Task DeleteAsync(ArrApplicationKind kind, string instanceId, CancellationToken token)
    {
        Items.RemoveAll(issue => issue.Kind == kind && issue.InstanceId == instanceId);
        return Task.CompletedTask;
    }
}
