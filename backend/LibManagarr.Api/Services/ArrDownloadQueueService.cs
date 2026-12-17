using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed partial class ArrDownloadQueueService(ISettingsService settingsService, ArrDownloadService downloads,
    ArrQueueClient client, QueueSnapshotCache queue, ILogger<ArrDownloadQueueService> logger, ArrWebhookService? webhooks = null)
{
    // Upstream exception messages may contain private URLs or response data.
    [LoggerMessage(Level = LogLevel.Warning, Message = "Cannot verify {Kind} webhook for {InstanceId} ({ErrorType}). Keeping regular queue checks.")]
    private static partial void LogWebhookCheckFailure(ILogger logger, ArrApplicationKind kind, string instanceId, string errorType);

    public async Task CheckAsync(CancellationToken token, IReadOnlySet<ArrInstanceEvent>? requested = null, bool periodic = true)
    {
        AppSettings settings = await settingsService.GetSnapshotAsync(token);
        HashSet<ArrInstanceEvent> configured = [];
        foreach (ArrApplicationKind kind in new[] { ArrApplicationKind.Sonarr, ArrApplicationKind.Radarr })
        {
            foreach (ArrInstanceSettings instance in kind == ArrApplicationKind.Sonarr ? settings.SonarrInstances : settings.RadarrInstances)
            {
                ArrInstanceEvent key = new(kind, instance.Id);
                configured.Add(key);
                bool triggered = requested?.Contains(key) == true;
                if (!periodic && !triggered) continue;
                try
                {
                    HashSet<string> active = await downloads.GetActiveKeysAsync(kind, instance.Id, token);
                    if (!triggered && active.Count == 0 && queue.CanDefer(kind, instance)) continue;
                    using CancellationTokenSource timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                    timeout.CancelAfter(TimeSpan.FromSeconds(20));
                    var queueSnapshot = await client.GetQueueAsync(kind, instance, timeout.Token);
                    // A webhook may precede the ARR queue update. Keep the next regular check in that case.
                    bool idle = !triggered && active.Count == 0 && queueSnapshot.Entries.Count == 0;
                    bool verified = idle && await HasWorkingWebhookAsync(kind, instance, token);
                    queue.Publish(kind, instance, queueSnapshot.Entries, verified);
                    await downloads.ReconcileQueueAsync(kind, instance, active, queueSnapshot.Downloads, token, queueSnapshot.Pending);
                }
                catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
                catch (Exception exception)
                {
                    queue.MarkFailure(kind, instance, exception is OperationCanceledException
                        ? "The request timed out."
                        : "The queue could not be read.");
                    logger.LogWarning(exception, "ARR queue check failed for {Kind} instance {InstanceId}; download observations are retained.",
                        kind, instance.Id);
                }
            }
        }

        queue.RetainOnly(configured);
    }

    private async Task<bool> HasWorkingWebhookAsync(ArrApplicationKind kind, ArrInstanceSettings instance, CancellationToken token)
    {
        if (webhooks is null || instance.WebhookVerifiedAt is null || string.IsNullOrEmpty(instance.WebhookToken)) return false;
        try
        {
            return (await webhooks.GetAsync(kind, instance.Id, null, token)).Configured;
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
        catch (Exception exception)
        {
            LogWebhookCheckFailure(logger, kind, instance.Id, exception.GetType().Name);
            return false;
        }
    }
}
