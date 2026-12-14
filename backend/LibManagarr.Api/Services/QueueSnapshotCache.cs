using System.Collections.Concurrent;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

/// <summary>
/// Last complete queue read per instance, published only once every page of that read agreed with
/// <c>totalRecords</c>. The queue page answers from here alone, so opening it never reaches an instance.
/// </summary>
public sealed class QueueSnapshotCache(TimeProvider clock)
{
    private readonly ConcurrentDictionary<string, InstanceState> states = new(StringComparer.Ordinal);

    public void Publish(ArrApplicationKind kind, ArrInstanceSettings instance, IReadOnlyList<QueueEntry> entries)
    {
        states[Key(kind, instance)] = new InstanceState(Fingerprint(instance), entries, clock.GetUtcNow().ToUniversalTime(), false, null);
    }

    /// <summary>A failed read keeps the last complete rows and marks them outdated; without one it reports the failure.</summary>
    public void MarkFailure(ArrApplicationKind kind, ArrInstanceSettings instance, string error)
    {
        string key = Key(kind, instance);
        if (!states.TryGetValue(key, out InstanceState? previous) || previous.Fingerprint != Fingerprint(instance))
            states[key] = new InstanceState(Fingerprint(instance), [], null, false, error);
        else
            states[key] = previous with { Stale = true, Error = previous.FetchedAt.HasValue ? null : error };
    }

    /// <summary>Repointing an instance id at another server drops the rows that came from the previous one.</summary>
    public QueueInstanceState? StateFor(ArrApplicationKind kind, ArrInstanceSettings instance)
    {
        string key = Key(kind, instance);
        if (states.TryGetValue(key, out InstanceState? stored) && stored.Fingerprint == Fingerprint(instance))
            return new QueueInstanceState(stored.Entries, stored.FetchedAt, stored.Stale, stored.Error);

        states.TryRemove(key, out _);
        return null;
    }

    /// <summary>An instance that left the settings has no rows that anybody could still ask for.</summary>
    public void RetainOnly(IReadOnlySet<string> keys)
    {
        foreach (string key in states.Keys.Where(key => !keys.Contains(key)))
        {
            states.TryRemove(key, out _);
        }
    }

    public static string Key(ArrApplicationKind kind, ArrInstanceSettings instance) => $"{kind}:{instance.Id}";

    private static string Fingerprint(ArrInstanceSettings instance) => $"{instance.BaseUrl.TrimEnd('/')}|{instance.ApiKey}";

    private sealed record InstanceState(string Fingerprint, IReadOnlyList<QueueEntry> Entries, DateTimeOffset? FetchedAt, bool Stale,
        string? Error);
}

public sealed record QueueInstanceState(IReadOnlyList<QueueEntry> Entries, DateTimeOffset? FetchedAt, bool Stale, string? Error);
