using System.Threading.Channels;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

/// <summary>One pending refresh per instance. Deliveries during a read wake the next pass.</summary>
public sealed class QueueUpdateSignals
{
    private readonly Lock gate = new();
    private HashSet<ArrInstanceEvent> pending = [];
    private readonly Channel<bool> wake = Channel.CreateBounded<bool>(1);

    public void Request(ArrApplicationKind kind, string instanceId)
    {
        lock (gate)
        {
            pending.Add(new(kind, instanceId));
            wake.Writer.TryWrite(true);
        }
    }

    public Task<bool> WaitAsync(CancellationToken token) => wake.Reader.WaitToReadAsync(token).AsTask();

    public IReadOnlySet<ArrInstanceEvent> Take()
    {
        lock (gate)
        {
            wake.Reader.TryRead(out _);
            var result = pending;
            pending = [];
            return result;
        }
    }
}
