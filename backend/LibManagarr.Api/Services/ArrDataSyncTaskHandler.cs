using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed partial class ArrDataSyncTaskHandler(
    ISettingsService settingsService,
    ISnapshotSyncService snapshotSyncService,
    ILogger<ArrDataSyncTaskHandler> logger,
    ActivityRegistry activities) : IScheduledTaskHandler
{
    [LoggerMessage(Level = LogLevel.Information, Message = "Skipping active sync for {Kind} instance {InstanceName}.")]
    private static partial void LogSkippedSync(ILogger logger, ArrApplicationKind kind, string instanceName);

    public string TaskKey => "arrDataSync";

    public async Task ExecuteAsync(CancellationToken cancellationToken)
    {
        AppSettings settings = await settingsService.GetSnapshotAsync(cancellationToken);
        // An empty configuration is not a failing run: the task stays switched on, the next regular slot
        // stays its own, and once an instance is configured the following run simply picks it up. A
        // configured-but-unreachable instance never comes through here; it keeps its per-instance error path.
        if (settings.SonarrInstances.Count == 0 && settings.RadarrInstances.Count == 0)
        {
            logger.LogInformation("Skipping Arr data sync: no Sonarr or Radarr instances are configured.");
            return;
        }
        await RunSyncCycleAsync(settings, cancellationToken);
    }

    private async Task RunSyncCycleAsync(AppSettings settings, CancellationToken cancellationToken)
    {
        var instances = settings.SonarrInstances.Select(instance => (ArrApplicationKind.Sonarr, instance))
            .Concat(settings.RadarrInstances.Select(instance => (ArrApplicationKind.Radarr, instance)));
        var pending = new Queue<(ArrApplicationKind Kind, ArrInstanceSettings Instance, ActivityRegistry.ActivityLease Lease)>();
        try
        {
            foreach (var (kind, instance) in instances)
            {
                var lease = activities.TryReserveSync(kind, instance.Id);
                if (lease is null)
                    LogSkippedSync(logger, kind, instance.Name);
                else
                    pending.Enqueue((kind, instance, lease));
            }

            int total = pending.Count;
            activities.ReportSyncProgress(0, total);
            while (pending.TryDequeue(out var item))
            {
                using (item.Lease)
                    await RunSyncSafelyAsync(item.Kind, item.Instance, cancellationToken);
                activities.ReportSyncProgress(total - pending.Count, total);
            }
        }
        finally
        {
            foreach (var item in pending) item.Lease.Dispose();
        }
    }

    private async Task RunSyncSafelyAsync(
        ArrApplicationKind kind,
        ArrInstanceSettings instance,
        CancellationToken cancellationToken)
    {
        try
        {
            await snapshotSyncService.SyncAsync(
                new SyncInstanceRequest
                {
                    Kind = kind,
                    InstanceId = instance.Id
                },
                cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { throw; }
        catch (Exception exception)
        {
            logger.LogError(
                exception,
                "Scheduled sync failed for {Kind} instance {InstanceName}.",
                kind,
                instance.Name);
        }
    }
}
