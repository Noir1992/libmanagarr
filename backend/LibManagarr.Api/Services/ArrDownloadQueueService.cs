using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class ArrDownloadQueueService(ISettingsService settingsService, ArrDownloadService downloads,
    ArrQueueClient client, ILogger<ArrDownloadQueueService> logger)
{
    public async Task CheckAsync(CancellationToken token)
    {
        AppSettings settings = await settingsService.GetSnapshotAsync(token);
        foreach (ArrApplicationKind kind in new[] { ArrApplicationKind.Sonarr, ArrApplicationKind.Radarr })
        {
            foreach (ArrInstanceSettings instance in kind == ArrApplicationKind.Sonarr ? settings.SonarrInstances : settings.RadarrInstances)
            {
                try
                {
                    HashSet<string> active = await downloads.GetActiveKeysAsync(kind, instance.Id, token);
                    if (active.Count == 0) continue;
                    using CancellationTokenSource timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                    timeout.CancelAfter(TimeSpan.FromSeconds(20));
                    var ids = await client.GetDownloadIdsAsync(kind, instance, timeout.Token);
                    await downloads.ReconcileQueueAsync(kind, instance, active, ids, token);
                }
                catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
                catch (Exception exception)
                {
                    logger.LogWarning(exception, "ARR queue check failed for {Kind} instance {InstanceId}; download observations are retained.",
                        kind, instance.Id);
                }
            }
        }
    }
}
