using System.Threading.Channels;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record RequestCountSnapshot(string Generation, long Revision, int? Pending, DateTimeOffset? CheckedAt, string Status);

/// <summary>One cache and one upstream read for all browser sessions.</summary>
public sealed class RequestCountService(ISettingsService settings, SeerrClient client, TimeProvider clock,
    RequestUpdateSignals signals, IHostApplicationLifetime lifetime)
{
    private readonly Lock gate = new();
    private readonly HashSet<Channel<RequestCountSnapshot>> subscribers = [];
    private RequestCountSnapshot snapshot = new(Guid.NewGuid().ToString("N"), 0, null, null, "notConfigured");
    private Task<RequestCountSnapshot>? reading;
    private string? instanceKey;
    private long snapshotSettingsRevision = -1;
    private long snapshotChangeRevision = -1;

    public async Task<RequestCountSnapshot> GetAsync(bool refresh, CancellationToken token)
    {
        long requiredChange = signals.ChangeRevision;
        while (true)
        {
            Task<RequestCountSnapshot> result;
            lock (gate)
            {
                if (!refresh && snapshotSettingsRevision == signals.SettingsRevision) return snapshot;
                if (reading is null || reading.IsCompleted) reading = ReadAsync();
                result = reading;
            }
            await result.WaitAsync(token);
            lock (gate)
            {
                // A refresh sharing a read that predates its change must perform a follow-up read.
                if (snapshotSettingsRevision == signals.SettingsRevision && snapshotChangeRevision >= requiredChange) return snapshot;
            }
        }
    }

    private async Task<RequestCountSnapshot> ReadAsync()
    {
        // Always leave the lock before asynchronous work, including synchronous test clients.
        await Task.Yield();
        CancellationToken token = lifetime.ApplicationStopping;
        while (true)
        {
            long version = signals.SettingsRevision;
            long change = signals.ChangeRevision;
            SeerrInstanceSettings? instance = (await settings.GetSnapshotAsync(token)).Seerr;
            string? key = instance is null ? null : $"{instance.Id}\n{instance.BaseUrl}\n{instance.ApiKey}";
            int? pending = null;
            string status = "notConfigured";
            if (instance is not null)
            {
                try { pending = await client.GetPendingCountAsync(instance, token); status = "ok"; }
                catch (Exception error) when (error is HttpRequestException or System.Text.Json.JsonException || error is OperationCanceledException && !token.IsCancellationRequested)
                { status = "unreachable"; }
            }
            if (version != signals.SettingsRevision) continue;
            lock (gate)
            {
                if (version != signals.SettingsRevision) continue;
                bool sameInstance = key == instanceKey;
                DateTimeOffset? checkedAt = sameInstance ? snapshot.CheckedAt : null;
                if (status == "ok") checkedAt = clock.GetUtcNow();
                instanceKey = key;
                snapshotSettingsRevision = version;
                snapshotChangeRevision = change;
                snapshot = snapshot with
                {
                    Revision = snapshot.Revision + 1,
                    Pending = pending ?? (sameInstance && instance is not null ? snapshot.Pending : null),
                    CheckedAt = checkedAt,
                    Status = status
                };
                return snapshot;
            }
        }
    }

    public void Publish(RequestCountSnapshot value)
    {
        lock (gate)
            foreach (Channel<RequestCountSnapshot> subscriber in subscribers) subscriber.Writer.TryWrite(value);
    }

    public Subscription Subscribe()
    {
        Channel<RequestCountSnapshot> channel = Channel.CreateBounded<RequestCountSnapshot>(new BoundedChannelOptions(1)
        { FullMode = BoundedChannelFullMode.DropOldest, AllowSynchronousContinuations = false });
        lock (gate) subscribers.Add(channel);
        return new(channel.Reader, () => { lock (gate) { subscribers.Remove(channel); channel.Writer.TryComplete(); } });
    }

    public sealed class Subscription(ChannelReader<RequestCountSnapshot> reader, Action close) : IDisposable
    {
        public ChannelReader<RequestCountSnapshot> Reader { get; } = reader;
        public void Dispose() => close();
    }
}
