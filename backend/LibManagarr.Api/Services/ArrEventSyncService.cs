namespace LibManagarr.Api.Services;

public sealed class ArrEventSyncService(
    ArrEvents events,
    IServiceScopeFactory scopes,
    SymlinkChangeHub changes,
    ILogger<ArrEventSyncService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                IReadOnlyList<ArrInstanceEvent> batch = await events.WaitForBatchAsync(stoppingToken);
                foreach (ArrInstanceEvent instance in batch)
                {
                    try
                    {
                        await using AsyncServiceScope scope = scopes.CreateAsyncScope();
                        ISnapshotSyncService sync = scope.ServiceProvider.GetRequiredService<ISnapshotSyncService>();
                        await sync.SyncAsync(new() { Kind = instance.Kind, InstanceId = instance.InstanceId }, stoppingToken);
                        changes.Publish("library");
                        if (scope.ServiceProvider.GetService<PlaybackStore>()?.Servers.Length > 0)
                            await scope.ServiceProvider.GetRequiredService<ScheduledTaskService>().MarkDueNowAsync("watchDataSync", stoppingToken);
                    }
                    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { throw; }
                    catch (Exception exception)
                    {
                        logger.LogError(exception, "ARR event sync failed for {Kind} instance {InstanceId}; scheduled reconciliation remains due.",
                            instance.Kind, instance.InstanceId);
                    }
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        { /* Shutdown leaves reconciliation to the existing scheduled task. */ }
    }
}
