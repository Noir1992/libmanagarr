using System.Text.Json.Serialization;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed record Activity(string Type, string State,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Kind = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? InstanceId = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? TaskKey = null);

public sealed class ActivityRegistry(SymlinkChangeHub changes)
{
    private readonly Lock gate = new();
    private readonly Dictionary<Activity, HashSet<ActivityLease>> entries = [];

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

    private static Activity Visible(Activity key, HashSet<ActivityLease> leases) =>
        leases.Any(lease => lease.Running) ? key with { State = "running" } : key;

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
        internal bool Running { get; private set; }

        public void MarkRunning() => Update(remove: false);
        public void Dispose() => Update(remove: true);

        private void Update(bool remove)
        {
            lock (registry.gate)
            {
                if (!registry.entries.TryGetValue(key, out var leases) || !leases.Contains(this)) return;
                Activity previous = Visible(key, leases);
                if (remove) leases.Remove(this);
                else Running = true;
                if (leases.Count == 0) registry.entries.Remove(key);
                if (leases.Count == 0 || previous != Visible(key, leases)) registry.Notify();
            }
        }
    }

    private void Notify() => changes.Publish("activities");
}
