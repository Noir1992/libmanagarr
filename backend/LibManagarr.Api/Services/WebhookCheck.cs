using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class WebhookCheck(IWebhookIssueStore issues, TimeProvider clock, ILogger<WebhookCheck> logger)
{
    public Task ClearAsync(ArrApplicationKind kind, string id, CancellationToken token) =>
        issues.DeleteAsync(kind, id, token);

    public async Task RunAsync(ArrApplicationKind kind, string id, Func<Task<bool>> verify, CancellationToken token)
    {
        WebhookIssueReason? reason;
        try
        {
            reason = await verify() ? null : WebhookIssueReason.WebhookMissing;
        }
        catch (ApiProblemException error)
        {
            reason = error.WebhookReason ?? WebhookIssueReason.RequestRejected;
        }
        catch (Exception error) when (error is HttpRequestException or OperationCanceledException or TimeoutException)
        {
            reason = error is HttpRequestException { StatusCode: not null }
                ? WebhookIssueReason.RequestRejected : WebhookIssueReason.InstanceUnreachable;
        }
        catch (Exception error) when (error is System.Text.Json.JsonException or InvalidOperationException or FormatException or ArgumentException)
        {
            reason = WebhookIssueReason.RequestRejected;
        }

        token.ThrowIfCancellationRequested();
        if (reason is null)
        {
            await ClearAsync(kind, id, token);
            return;
        }
        var now = clock.GetUtcNow();
        await issues.SaveAsync(new(kind, id, reason.Value, null, now, now), token);
        logger.LogWarning("Webhook check failed for {Kind} instance {InstanceId}: {Reason}", kind, id, reason);
    }
}
