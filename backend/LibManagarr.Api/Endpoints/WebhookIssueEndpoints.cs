using LibManagarr.Api.Services;

namespace LibManagarr.Api.Endpoints;

public static class WebhookIssueEndpoints
{
    public static void MapWebhookIssueEndpoints(this RouteGroupBuilder group)
    {
        group.MapGet("/webhook-issues", async (IWebhookIssueStore store, ISettingsService settings, CancellationToken token) =>
        {
            var issues = await store.GetAllAsync(token);
            var active = WebhookCheckTaskHandler.Configured(await settings.GetSnapshotAsync(token)).ToHashSet();
            return issues.Where(issue => active.Contains((issue.Kind, issue.InstanceId))).ToArray();
        });
    }
}
