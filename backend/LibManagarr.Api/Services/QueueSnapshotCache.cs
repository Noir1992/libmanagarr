using System.Collections.Concurrent;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

/// <summary>
/// Last complete queue read per instance, published only once every page of that read agreed with
/// <c>totalRecords</c>. The queue page answers from here alone, so opening it never reaches an instance.
/// </summary>
public sealed class QueueSnapshotCache(TimeProvider clock, SymlinkChangeHub? changes = null)
{
    private readonly ConcurrentDictionary<ArrInstanceEvent, InstanceState> states = new();

    public HashSet<ArrInstanceEvent> DownloadingInstances() =>
        states.Where(pair => !pair.Value.Stale && pair.Value.Entries.Any(entry => entry.State == "downloading"))
            .Select(pair => pair.Key).ToHashSet();

    public void Publish(ArrApplicationKind kind, ArrInstanceSettings instance, IReadOnlyList<QueueEntry> entries,
        bool webhookConfigured = false)
    {
        ArrInstanceEvent key = new(kind, instance.Id);
        states.TryGetValue(key, out InstanceState? previous);
        var fingerprint = ConnectionKey(instance);
        var connection = previous?.Fingerprint == fingerprint ? previous.Connection : new QueueConnection();
        connection.Reconcile(entries);
        var current = new InstanceState(fingerprint, connection, entries, clock.GetUtcNow(), false, null,
            webhookConfigured ? instance.WebhookVerifiedAt : null);
        states[key] = current;
        if (previous is null || previous.Fingerprint != current.Fingerprint || previous.Stale || previous.Error is not null
            || previous.Entries.Count != entries.Count || !previous.Entries.Zip(entries, SameRow).All(equal => equal))
            changes?.Publish("queue");
    }

    public bool CanDefer(ArrApplicationKind kind, ArrInstanceSettings instance) =>
        instance.WebhookVerifiedAt.HasValue && !string.IsNullOrEmpty(instance.WebhookToken)
        && states.TryGetValue(new(kind, instance.Id), out InstanceState? state)
        && state.Fingerprint == ConnectionKey(instance) && state.VerifiedAt == instance.WebhookVerifiedAt
        && !state.Stale && state.Entries.Count == 0 && clock.GetUtcNow() - state.FetchedAt < TimeSpan.FromMinutes(5);

    private static bool SameRow(QueueEntry a, QueueEntry b) =>
        a.QueueId == b.QueueId && a.DownloadId == b.DownloadId && a.DownloadClient == b.DownloadClient && a.PendingRelease == b.PendingRelease
        && a.MediaId == b.MediaId && a.EpisodeId == b.EpisodeId && a.ReleaseTitle == b.ReleaseTitle && a.MediaTitle == b.MediaTitle && a.Year == b.Year
        && a.SeasonNumber == b.SeasonNumber && a.EpisodeNumber == b.EpisodeNumber && a.Quality == b.Quality
        && a.Size == b.Size && a.SizeLeft == b.SizeLeft && a.CustomFormatScore == b.CustomFormatScore && a.State == b.State
        && a.Languages.SequenceEqual(b.Languages) && a.CustomFormatNames.SequenceEqual(b.CustomFormatNames)
        && a.Details.Status == b.Details.Status && a.Details.DelayedUntil == b.Details.DelayedUntil
        && a.Details.TrackedDownloadState == b.Details.TrackedDownloadState
        && a.Details.TrackedDownloadStatus == b.Details.TrackedDownloadStatus
        && (a.Details.Messages ?? []).SequenceEqual(b.Details.Messages ?? []);

    /// <summary>A failed read keeps the last complete rows and marks them outdated; without one it reports the failure.</summary>
    public void MarkFailure(ArrApplicationKind kind, ArrInstanceSettings instance, string error)
    {
        ArrInstanceEvent key = new(kind, instance.Id);
        states.TryGetValue(key, out InstanceState? previous);
        var fingerprint = ConnectionKey(instance);
        InstanceState current = previous?.Fingerprint != fingerprint
            ? new InstanceState(fingerprint, new QueueConnection(), [], null, false, error, null)
            : previous.FetchedAt is null ? previous with { Error = error } : previous with { Stale = true };
        if (previous == current) return;
        states[key] = current;
        changes?.Publish("queue");
    }

    // Validate a library link without evicting a newer queue snapshot during a settings change.
    public bool MatchesConnection(ArrApplicationKind kind, ArrInstanceSettings instance, Guid connectionId, int? mediaId = null) =>
        states.TryGetValue(new(kind, instance.Id), out var state)
        && state.Connection.Id == connectionId && state.Fingerprint == ConnectionKey(instance)
        && (mediaId is null || state.Entries.Any(entry => entry.MediaId == mediaId));

    /// <summary>Repointing an instance id at another server drops the rows that came from the previous one.</summary>
    public QueueInstanceState? StateFor(ArrApplicationKind kind, ArrInstanceSettings instance)
    {
        ArrInstanceEvent key = new(kind, instance.Id);
        if (states.TryGetValue(key, out InstanceState? stored) && stored.Fingerprint == ConnectionKey(instance))
            return new QueueInstanceState(stored.Connection, stored.Entries, stored.FetchedAt, stored.Stale, stored.Error);

        if (stored is not null) states.TryRemove(new KeyValuePair<ArrInstanceEvent, InstanceState>(key, stored));
        return null;
    }

    /// <summary>An instance that left the settings has no rows that anybody could still ask for.</summary>
    public void RetainOnly(IReadOnlySet<ArrInstanceEvent> keys)
    {
        foreach (ArrInstanceEvent key in states.Keys.Where(key => !keys.Contains(key)))
        {
            if (states.TryRemove(key, out _)) changes?.Publish("queue");
        }
    }

    private static string ConnectionKey(ArrInstanceSettings instance) => $"{instance.BaseUrl.TrimEnd('/')}|{instance.ApiKey}";

    private sealed record InstanceState(string Fingerprint, QueueConnection Connection, IReadOnlyList<QueueEntry> Entries,
        DateTimeOffset? FetchedAt, bool Stale, string? Error, DateTimeOffset? VerifiedAt);
}

// Shared across reads of one connection only. A failed read cannot clear an uncertain submission.
public sealed class QueueConnection
{
    public Guid Id { get; } = Guid.NewGuid();
    private readonly ConcurrentDictionary<int, QueueEntry> uncertain = new();

    internal void MarkUncertain(QueueEntry row) => uncertain[row.QueueId] = row;

    internal bool IsUncertain(QueueEntry row) =>
        uncertain.TryGetValue(row.QueueId, out var previous) && SameRelease(previous, row);

    internal void Reconcile(IReadOnlyList<QueueEntry> entries)
    {
        foreach (var pair in uncertain)
            if (!entries.Any(row => SameRelease(pair.Value, row))) uncertain.TryRemove(pair);
    }

    private static bool SameRelease(QueueEntry previous, QueueEntry row) =>
        row.PendingRelease && previous.QueueId == row.QueueId && previous.ReleaseTitle == row.ReleaseTitle
        && previous.MediaId == row.MediaId && previous.EpisodeId == row.EpisodeId;
}

public sealed record QueueInstanceState(QueueConnection Connection, IReadOnlyList<QueueEntry> Entries,
    DateTimeOffset? FetchedAt, bool Stale, string? Error);
