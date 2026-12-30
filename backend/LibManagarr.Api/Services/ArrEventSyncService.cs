namespace LibManagarr.Api.Services;

public sealed class ArrEventSyncService(
    ArrEvents events,
    IServiceScopeFactory scopes,
    SymlinkChangeHub changes,
    ActivityRegistry activities,
    ILogger<ArrEventSyncService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                IReadOnlyList<ArrInstanceEvent> batch = await events.WaitForBatchAsync(stoppingToken);
                await ProcessBatchAsync(batch, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        { /* Shutdown leaves reconciliation to the existing scheduled task. */ }
    }

    private async Task ProcessBatchAsync(IReadOnlyList<ArrInstanceEvent> batch, CancellationToken stoppingToken)
    {
        // Webhooks must run even when another sync is already pending for the same instance.
        var pending = new Queue<ActivityRegistry.ActivityLease>();
        try
        {
            foreach (var instance in batch)
                pending.Enqueue(activities.EnqueueSync(instance.Kind, instance.InstanceId));

            foreach (var instance in batch)
            {
                using var reservation = pending.Dequeue();
                await ProcessInstanceAsync(instance, stoppingToken);
            }
        }
        finally
        {
            foreach (var reservation in pending) reservation.Dispose();
        }
    }

    private async Task ProcessInstanceAsync(ArrInstanceEvent instance, CancellationToken stoppingToken)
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
