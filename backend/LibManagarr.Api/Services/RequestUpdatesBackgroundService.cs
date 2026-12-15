namespace LibManagarr.Api.Services;

public sealed partial class RequestUpdatesBackgroundService(RequestUpdateSignals signals, RequestCountService counts,
    SeerrWebhookService webhook, ISettingsService settings, TimeProvider clock, ILogger<RequestUpdatesBackgroundService> logger) : BackgroundService
{
    // Upstream exception messages may contain private URLs or response data.
    [LoggerMessage(Level = LogLevel.Warning, Message = "Request refresh failed ({ErrorType}).")]
    private static partial void LogRefreshFailure(ILogger logger, string errorType);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        signals.SettingsChanged();
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (signals.TakeConfigurationCheck() && (await settings.GetSnapshotAsync(stoppingToken)).Seerr is not null)
                    await webhook.GetAsync(stoppingToken);

                if (signals.Reader.TryRead(out _))
                {
                    // A small bounded debounce absorbs duplicate deliveries and parallel writes.
                    await Task.Delay(TimeSpan.FromMilliseconds(100), clock, stoppingToken);
                    while (signals.Reader.TryRead(out _)) { /* The refresh below covers all pending signals. */ }
                    counts.Publish(await counts.GetAsync(true, stoppingToken));
                }

                var instance = (await settings.GetSnapshotAsync(stoppingToken)).Seerr;
                bool poll = instance is not null && instance.WebhookConfigured != true;
                // A settings change coalesced during the debounce still requires its mode check.
                if (signals.NeedsConfigurationCheck) signals.Request();
                using CancellationTokenSource wait = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                Task<bool> next = signals.Reader.WaitToReadAsync(wait.Token).AsTask();
                if (poll)
                {
                    Task interval = Task.Delay(TimeSpan.FromSeconds(60), clock, wait.Token);
                    if (await Task.WhenAny(next, interval) == interval) signals.Request();
                }
                else await next;
                await wait.CancelAsync();
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception error)
            {
                LogRefreshFailure(logger, error.GetType().Name);
                await Task.Delay(TimeSpan.FromSeconds(60), clock, stoppingToken);
                signals.Request();
            }
        }
    }
}
