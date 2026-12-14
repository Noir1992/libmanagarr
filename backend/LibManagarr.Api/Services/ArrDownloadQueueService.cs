using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class ArrDownloadQueueService(ISettingsService settingsService, ArrDownloadService downloads,
    ArrQueueClient client, QueueSnapshotCache queue, ILogger<ArrDownloadQueueService> logger)
{
    public async Task CheckAsync(CancellationToken token)
    {
        AppSettings settings = await settingsService.GetSnapshotAsync(token);
        HashSet<string> configured = [];
        foreach (ArrApplicationKind kind in new[] { ArrApplicationKind.Sonarr, ArrApplicationKind.Radarr })
        {
            foreach (ArrInstanceSettings instance in kind == ArrApplicationKind.Sonarr ? settings.SonarrInstances : settings.RadarrInstances)
            {
                configured.Add(QueueSnapshotCache.Key(kind, instance));
                try
                {
                    HashSet<string> active = await downloads.GetActiveKeysAsync(kind, instance.Id, token);
                    using CancellationTokenSource timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                    timeout.CancelAfter(TimeSpan.FromSeconds(20));
                    var queueSnapshot = await client.GetQueueAsync(kind, instance, timeout.Token);
                    queue.Publish(kind, instance, queueSnapshot.Entries);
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
}
