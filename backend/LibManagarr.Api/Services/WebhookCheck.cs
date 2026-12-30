using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record WebhookCheckFailure(WebhookIssueReason Reason, string? Detail = null)
{
    // Only application-defined codes and known event names may be persisted.
    public static WebhookCheckFailure? Configuration(IEnumerable<string> differences)
    {
        string detail = string.Join(',', differences.Distinct());
        return detail.Length == 0 ? null : new(WebhookIssueReason.ConfigurationMismatch, detail);
    }
}

public sealed class WebhookCheck(IWebhookIssueStore issues, TimeProvider clock, ILogger<WebhookCheck> logger)
{
    public Task ClearAsync(ArrApplicationKind kind, string id, CancellationToken token) =>
        issues.DeleteAsync(kind, id, token);

    public async Task RunAsync(ArrApplicationKind kind, string id, string instanceName, Func<Task<WebhookCheckFailure?>> verify, CancellationToken token)
    {
        var failure = await EvaluateAsync(verify, token);
        await ApplyAsync(kind, id, instanceName, failure, token);
    }

    internal static async Task<WebhookCheckFailure?> EvaluateAsync(Func<Task<WebhookCheckFailure?>> verify, CancellationToken token)
    {
        WebhookCheckFailure? failure;
        try
        {
            failure = await verify();
        }
        catch (ApiProblemException error)
        {
            failure = new(error.WebhookReason ?? WebhookIssueReason.RequestRejected);
        }
        catch (Exception error) when (error is HttpRequestException or OperationCanceledException or TimeoutException)
        {
            failure = new(error is HttpRequestException { StatusCode: not null }
                ? WebhookIssueReason.RequestRejected : WebhookIssueReason.InstanceUnreachable);
        }
        catch (Exception error) when (error is System.Text.Json.JsonException or InvalidOperationException or FormatException or ArgumentException)
        {
            failure = new(WebhookIssueReason.RequestRejected);
        }

        token.ThrowIfCancellationRequested();
        return failure;
    }

    internal async Task ApplyAsync(ArrApplicationKind kind, string id, string instanceName, WebhookCheckFailure? failure, CancellationToken token)
    {
        if (failure is null)
        {
            await ClearAsync(kind, id, token);
            return;
        }
        var now = clock.GetUtcNow();
        await issues.SaveAsync(new(kind, id, failure.Reason, failure.Detail, now, now), token);
        logger.LogWarning("Webhook check failed for {Kind} instance {InstanceName} ({InstanceId}): {Reason}",
            kind, instanceName.ReplaceLineEndings(" "), id, failure.Reason);
    }
}
