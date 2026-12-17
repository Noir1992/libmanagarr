namespace LibManagarr.Api.Services;

public sealed class ArrDownloadQueueBackgroundService(IServiceScopeFactory scopes, TimeProvider clock, QueueUpdateSignals signals, QueueSnapshotCache queue,
    ILogger<ArrDownloadQueueBackgroundService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using PeriodicTimer timer = new(TimeSpan.FromSeconds(30), clock);
        try
        {
            // Only this loop starts reads. Webhook bursts cannot overlap a periodic pass or reset its deadline.
            Task<bool> tick = Task.FromResult(true);
            Task? progress = null;
            HashSet<ArrInstanceEvent> downloading = [];
            Task<bool> wake = signals.WaitAsync(stoppingToken);
            while (!stoppingToken.IsCancellationRequested)
            {
                if (progress is null) await Task.WhenAny(tick, wake);
                else await Task.WhenAny(tick, wake, progress);
                if (wake.IsCompleted) await Task.Delay(TimeSpan.FromMilliseconds(500), clock, stoppingToken);
                bool periodic = tick.IsCompleted;
                if (periodic)
                {
                    if (!await tick) break;
                    tick = timer.WaitForNextTickAsync(stoppingToken).AsTask();
                }
                // Combine coincident checks so each instance is read at most once per pass.
                bool refreshProgress = progress?.IsCompleted == true;
                HashSet<ArrInstanceEvent> requested = !periodic && refreshProgress ? downloading : [];
                if (wake.IsCompleted)
                {
                    if (!await wake) break;
                    requested.UnionWith(signals.Take());
                    wake = signals.WaitAsync(stoppingToken);
                }
                try
                {
                    await using AsyncServiceScope scope = scopes.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<ArrDownloadQueueService>().CheckAsync(stoppingToken, requested, periodic);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { throw; }
                catch (Exception exception) { logger.LogError(exception, "ARR active download check failed."); }

                downloading = queue.DownloadingInstances();
                if (periodic || refreshProgress || downloading.Count == 0) progress = null;
                if (downloading.Count > 0) progress ??= Task.Delay(TimeSpan.FromSeconds(5), clock, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        { /* Normal shutdown; persisted active observations are checked again after restart. */ }
    }
}
