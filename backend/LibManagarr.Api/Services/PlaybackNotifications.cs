using System.Threading.Channels;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record PlaybackNotice(string ServerId, string UserId, Guid Item, string Secret);

public sealed class PlaybackNotifications
{
    private readonly Channel<PlaybackNotice> queue = Channel.CreateBounded<PlaybackNotice>(512);
    internal ChannelReader<PlaybackNotice> Reader => queue.Reader;
    public bool Enqueue(PlaybackNotice notice) => queue.Writer.TryWrite(notice);
}

public sealed class PlaybackEventWorker(PlaybackNotifications notifications, IServiceScopeFactory scopes,
    ILogger<PlaybackEventWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var notice in notifications.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<PlaybackService>().ReceiveAsync(notice, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "Jellyfin event reconciliation failed. Watch Data Sync will retry.");
            }
        }
    }
}
