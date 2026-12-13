using System.Threading.Channels;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record ArrInstanceEvent(ArrApplicationKind Kind, string InstanceId);

/// <summary>The pending set carries identities; the bounded channel only wakes the reader.</summary>
public sealed class ArrEvents(TimeProvider clock)
{
    public static readonly TimeSpan QuietWindow = TimeSpan.FromSeconds(15);
    public static readonly TimeSpan MaximumDelay = TimeSpan.FromMinutes(1);
    private readonly Lock gate = new();
    private readonly Dictionary<ArrInstanceEvent, Pending> pending = [];
    private readonly Channel<byte> signal = Channel.CreateBounded<byte>(new BoundedChannelOptions(1)
    {
        FullMode = BoundedChannelFullMode.DropWrite,
        SingleReader = true,
        SingleWriter = false
    });

    public void Request(ArrApplicationKind kind, string instanceId)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(instanceId);
        if (kind is not (ArrApplicationKind.Sonarr or ArrApplicationKind.Radarr))
            throw new ArgumentOutOfRangeException(nameof(kind));
        ArrInstanceEvent key = new(kind, instanceId);
        lock (gate)
        {
            DateTimeOffset now = clock.GetUtcNow();
            pending[key] = pending.TryGetValue(key, out Pending? previous)
                ? previous with { LastAt = now } : new(now, now);
            signal.Writer.TryWrite(0);
        }
    }

    public async Task<IReadOnlyList<ArrInstanceEvent>> WaitForBatchAsync(CancellationToken cancellationToken)
    {
        while (true)
        {
            cancellationToken.ThrowIfCancellationRequested();
            TimeSpan? wait;
            lock (gate)
            {
                DateTimeOffset now = clock.GetUtcNow();
                ArrInstanceEvent[] due = pending.Where(pair => pair.Value.DueAt <= now).Select(pair => pair.Key).ToArray();
                if (due.Length > 0)
                {
                    foreach (ArrInstanceEvent key in due) pending.Remove(key);
                    return due;
                }
                wait = pending.Count == 0 ? null : pending.Values.Min(value => value.DueAt) - now;
            }
            await WaitForSignalAsync(wait, cancellationToken);
        }
    }

    private async Task WaitForSignalAsync(TimeSpan? delay, CancellationToken cancellationToken)
    {
        using CancellationTokenSource waiting = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        Task wake = signal.Reader.ReadAsync(waiting.Token).AsTask();
        Task timer = delay.HasValue ? Task.Delay(delay.Value, clock, waiting.Token)
            : Task.Delay(Timeout.InfiniteTimeSpan, waiting.Token);
        try { await Task.WhenAny(wake, timer); }
        finally
        {
            await waiting.CancelAsync();
            try { await Task.WhenAll(wake, timer); }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            { /* The other branch of the signal/timer race was cancelled deliberately. */ }
        }
        cancellationToken.ThrowIfCancellationRequested();
    }

    private sealed record Pending(DateTimeOffset FirstAt, DateTimeOffset LastAt)
    {
        public DateTimeOffset DueAt => LastAt + QuietWindow < FirstAt + MaximumDelay
            ? LastAt + QuietWindow : FirstAt + MaximumDelay;
    }
}
