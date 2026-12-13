namespace LibManagarr.Api.Services;

public sealed class ArrDownloadQueueBackgroundService(IServiceScopeFactory scopes, TimeProvider clock,
    ILogger<ArrDownloadQueueBackgroundService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using PeriodicTimer timer = new(TimeSpan.FromSeconds(30), clock);
        try
        {
            do
            {
                try
                {
                    await using AsyncServiceScope scope = scopes.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<ArrDownloadQueueService>().CheckAsync(stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { throw; }
                catch (Exception exception) { logger.LogError(exception, "ARR active download check failed."); }
            } while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        { /* Normal shutdown; persisted active observations are checked again after restart. */ }
    }
}
