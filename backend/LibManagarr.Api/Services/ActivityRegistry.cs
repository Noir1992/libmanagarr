using System.Text.Json.Serialization;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record Activity(string Type, string State,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Kind = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? InstanceId = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? TaskKey = null)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public DateTimeOffset? StartedAt { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public SyncProgress? Progress { get; init; }
}

public sealed record SyncProgress(int Completed, int Total);

public sealed class ActivityRegistry(SymlinkChangeHub changes)
{
    private readonly Lock gate = new();
    // The sync task reserves instances in execution order. Keep that order when earlier entries finish.
    private readonly OrderedDictionary<Activity, HashSet<ActivityLease>> entries = [];

    public ActivityLease? TryReserveSync(ArrApplicationKind kind, string instanceId) =>
        Register(new("instanceSync", "queued", kind.ToString(), instanceId), exclusive: true);

    public ActivityLease EnqueueSync(ArrApplicationKind kind, string instanceId) =>
        Register(new("instanceSync", "queued", kind.ToString(), instanceId), exclusive: false)!;

    public bool IsSyncing(ArrApplicationKind kind, string instanceId)
    {
        lock (gate)
            return entries.ContainsKey(new("instanceSync", "queued", kind.ToString(), instanceId));
    }

    public ActivityLease StartTask(string taskKey) =>
        Register(new("task", "running", TaskKey: taskKey), exclusive: false)!;

    public IReadOnlyList<Activity> GetSnapshot()
    {
        lock (gate)
            return entries.Select(pair => Visible(pair.Key, pair.Value)).ToArray();
    }

    public void ReportSyncProgress(int completed, int total)
    {
        lock (gate)
        {
            if (!entries.TryGetValue(new("task", "running", TaskKey: "arrDataSync"), out var leases)) return;
            foreach (var lease in leases) lease.Progress = new(completed, total);
            Notify();
        }
    }

    private static Activity Visible(Activity key, HashSet<ActivityLease> leases)
    {
        var running = leases.FirstOrDefault(lease => lease.StartedAt.HasValue);
        return running is null ? key : key with { State = "running", StartedAt = running.StartedAt, Progress = running.Progress };
    }

    private ActivityLease? Register(Activity key, bool exclusive)
    {
        lock (gate)
        {
            if (!entries.TryGetValue(key, out var leases)) entries[key] = leases = [];
            else if (exclusive) return null;

            ActivityLease lease = new(this, key);
            leases.Add(lease);
            if (leases.Count == 1) changes.Publish("activities");
            return lease;
        }
    }

    public sealed class ActivityLease(ActivityRegistry registry, Activity key) : IDisposable
    {
        internal DateTimeOffset? StartedAt { get; private set; } = key.Type == "task" ? DateTimeOffset.UtcNow : null;
        internal SyncProgress? Progress { get; set; }

        public void MarkRunning() => Update(remove: false);
        public void Dispose() => Update(remove: true);

        private void Update(bool remove)
        {
            lock (registry.gate)
            {
                if (!registry.entries.TryGetValue(key, out var leases) || !leases.Contains(this)) return;
                Activity previous = Visible(key, leases);
                if (remove) leases.Remove(this);
                else StartedAt ??= DateTimeOffset.UtcNow;
                if (leases.Count == 0) registry.entries.Remove(key);
                if (leases.Count == 0 || previous != Visible(key, leases)) registry.Notify();
            }
        }
    }

    private void Notify() => changes.Publish("activities");
}
