namespace LibManagarr.Api.Services;

public sealed class ArrDownloadQueueBackgroundService(IServiceScopeFactory scopes, TimeProvider clock, QueueUpdateSignals signals,
    ILogger<ArrDownloadQueueBackgroundService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using PeriodicTimer timer = new(TimeSpan.FromSeconds(30), clock);
        try
        {
            // Only this loop starts reads. Webhook bursts cannot overlap a periodic pass or reset its deadline.
            Task<bool> tick = Task.FromResult(true);
            Task<bool> wake = signals.WaitAsync(stoppingToken);
            while (!stoppingToken.IsCancellationRequested)
            {
                await Task.WhenAny(tick, wake);
                if (wake.IsCompleted) await Task.Delay(TimeSpan.FromMilliseconds(500), clock, stoppingToken);
                bool periodic = tick.IsCompleted;
                if (periodic)
                {
                    if (!await tick) break;
                    tick = timer.WaitForNextTickAsync(stoppingToken).AsTask();
                }
                IReadOnlySet<ArrInstanceEvent> requested = new HashSet<ArrInstanceEvent>();
                if (wake.IsCompleted)
                {
                    if (!await wake) break;
                    requested = signals.Take();
                    wake = signals.WaitAsync(stoppingToken);
                }
                try
                {
                    await using AsyncServiceScope scope = scopes.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<ArrDownloadQueueService>().CheckAsync(stoppingToken, requested, periodic);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { throw; }
                catch (Exception exception) { logger.LogError(exception, "ARR active download check failed."); }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        { /* Normal shutdown; persisted active observations are checked again after restart. */ }
    }
}
