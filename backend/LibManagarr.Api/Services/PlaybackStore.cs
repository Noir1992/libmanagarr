using System.Text.Json;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services.Backup;
using Microsoft.Data.Sqlite;

namespace LibManagarr.Api.Services;

internal sealed record PlaybackIndex(MediaServer[] Servers, HashSet<PlaybackItem> Inventory,
    Dictionary<string, HashSet<string>>? Requests, int Unmatched, Dictionary<(string User, string Item), HashSet<string>> Keys);

// Publish a new immutable view only after SQLite commits. Library reads use the last
// complete view, including while a network sync is in progress.
public sealed class PlaybackStore(StoragePaths paths, BackupOperationCoordinator writes)
{
    private readonly BackupWriteGate gate = new(writes);
    private readonly string connectionString = new SqliteConnectionStringBuilder { DataSource = paths.DatabasePath }.ToString();
    private sealed record State(MediaServer[] Servers, PlaybackUser[] Users, PlaybackServerIdentity[] Identities,
        DateTimeOffset? LastObserved, DateTimeOffset? SeedBefore);
    private volatile State state = new([], [], [], null, null);
    internal PlaybackIndex? Index { get; set; }
    internal SemaphoreSlim Sync { get; } = new(1, 1);
    internal DateTimeOffset? SeedBefore => state.SeedBefore;
    internal bool NeedsSeed => !HasHistory || SeedBefore.HasValue;
    public bool HasHistory => state.LastObserved.HasValue;
    internal IReadOnlyList<PlaybackServerIdentity> Identities => state.Identities;
    public PlaybackHistoryStatus Status
    {
        get
        {
            var snapshot = state;
            return new(snapshot.Servers.Length > 0, snapshot.LastObserved.HasValue, snapshot.LastObserved);
        }
    }
    public MediaServer[] Servers => state.Servers;
    public PlaybackUser[] Users => state.Users;

    public async Task InitializeAsync(CancellationToken token)
    {
        await using var db = new SqliteConnection(connectionString);
        await db.OpenAsync(token);
        await using var transaction = (SqliteTransaction)await db.BeginTransactionAsync(token);
        using var command = db.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = WatchHistory.Schema + """

            CREATE TABLE IF NOT EXISTS playback_server_identities (
                provider TEXT NOT NULL, remote_id TEXT NOT NULL, server_id TEXT NOT NULL UNIQUE,
                PRIMARY KEY (provider, remote_id));
            CREATE TABLE IF NOT EXISTS playback_state (
                id INTEGER PRIMARY KEY CHECK(id=1), servers TEXT NOT NULL, users TEXT NOT NULL);
            INSERT OR IGNORE INTO playback_state VALUES(1,'[]','[]');
            """;
        await command.ExecuteNonQueryAsync(token);
        var history = new WatchHistory(db, transaction);
        history.Migrate(token);
        var lastObserved = history.LastObserved();
        var seedBefore = history.SeedBefore();
        List<PlaybackServerIdentity> identities = [];
        command.CommandText = "SELECT provider,remote_id,server_id FROM playback_server_identities";
        await using (var rows = await command.ExecuteReaderAsync(token))
        {
            while (await rows.ReadAsync(token))
                identities.Add(new(rows.GetString(0), rows.GetString(1), rows.GetString(2)));
        }
        command.CommandText = """
            SELECT servers, users FROM playback_state WHERE id=1;
            """;
        using var reader = await command.ExecuteReaderAsync(token);
        await reader.ReadAsync(token);
        var loaded = new State(JsonSerializer.Deserialize<MediaServer[]>(reader.GetString(0))!,
            JsonSerializer.Deserialize<PlaybackUser[]>(reader.GetString(1))!, identities.ToArray(), lastObserved, seedBefore);
        await reader.CloseAsync();
        await transaction.CommitAsync(token);
        Index = null;
        state = loaded;
    }

    public async Task SaveAsync(MediaServer[] expected, MediaServer[] updated, PlaybackUser[] current,
        WatchPoint? point, CancellationToken token, WatchSeed? seed = null,
        IReadOnlyList<PlaybackServerIdentity>? remember = null, bool deleteHistory = false)
    {
        if (deleteHistory && (updated.Length != 0 || current.Length != 0 || point != null || remember is { Count: > 0 }))
            throw new InvalidOperationException("Watch history can only be cleared without connections.");
        await gate.WaitAsync(token);
        try
        {
            if (Servers != expected) throw new InvalidOperationException("Media servers changed during sync.");
            await using var db = new SqliteConnection(connectionString);
            await db.OpenAsync(token);
            await using var transaction = (SqliteTransaction)await db.BeginTransactionAsync(token);
            using var command = db.CreateCommand();
            command.Transaction = transaction;
            command.CommandText = "UPDATE playback_state SET servers=$servers, users=$users WHERE id=1";
            command.Parameters.AddWithValue("$servers", JsonSerializer.Serialize(updated));
            command.Parameters.AddWithValue("$users", JsonSerializer.Serialize(current));
            await command.ExecuteNonQueryAsync(token);
            var history = new WatchHistory(db, transaction);
            var next = state with { Servers = updated, Users = current };
            if (deleteHistory)
            {
                history.Clear();
                command.CommandText = "DELETE FROM playback_server_identities";
                await command.ExecuteNonQueryAsync(token);
                next = next with { Identities = [], LastObserved = null, SeedBefore = null };
            }
            else if (remember is { Count: > 0 })
            {
                command.CommandText = "INSERT INTO playback_server_identities VALUES ($provider,$remote,$server)";
                foreach (var identity in remember)
                {
                    command.Parameters.Clear();
                    command.Parameters.AddWithValue("$provider", identity.Provider);
                    command.Parameters.AddWithValue("$remote", identity.RemoteId);
                    command.Parameters.AddWithValue("$server", identity.ServerId);
                    await command.ExecuteNonQueryAsync(token);
                }
                next = next with { Identities = [..next.Identities, ..remember] };
            }
            if (point is not null)
            {
                var previous = history.Head();
                if (seed != null && NeedsSeed)
                {
                    var estimate = seed.Write(history, token);
                    if (SeedBefore is { } boundary) history.FinishSeed(estimate, boundary);
                    else previous = estimate;
                }
                history.Append(previous, point, HasHistory ? Changes(Users, current) : []);
                next = next with { LastObserved = point.OccurredAt, SeedBefore = seed == null ? SeedBefore : null };
            }
            await transaction.CommitAsync(token);
            if (expected != updated || deleteHistory) Index = null;
            state = next;
        }
        finally { gate.Release(); }
    }

    private static List<ItemChange> Changes(PlaybackUser[] previous, PlaybackUser[] current)
    {
        List<ItemChange> changes = [];
        var old = previous.ToDictionary(u => u.Id);
        foreach (var user in current)
        {
            old.Remove(user.Id, out var prior);
            foreach (var (key, status) in user.Items)
            {
                PlaybackStatus? before = prior != null && prior.Items.TryGetValue(key, out var value) ? value : null;
                if (before != status) changes.Add(new(user.Id, key, before, status));
            }
            if (prior is null) continue;
            foreach (var (key, status) in prior.Items)
                if (!user.Items.ContainsKey(key)) changes.Add(new(user.Id, key, status, null));
        }
        foreach (var user in old.Values)
            foreach (var (key, status) in user.Items) changes.Add(new(user.Id, key, status, null));
        return changes;
    }

    public async Task<WatchTimeline> TimelineAsync(DateTimeOffset? start, DateTimeOffset? end, CancellationToken token)
    {
        await using var db = new SqliteConnection(connectionString);
        await db.OpenAsync(token);
        using var transaction = db.BeginTransaction(deferred: true);
        return new WatchHistory(db, transaction).Read(start, end, token);
    }

    public async Task<List<WatchPoint>> HistoryAsync(DateTimeOffset? start, DateTimeOffset? end, CancellationToken token)
    {
        var range = await TimelineAsync(start, end, token);
        var point = range.Initial;
        List<WatchPoint> history = [];
        if (point != null && (range.Changes.Count == 0 || range.Changes[0].OccurredAt != point.OccurredAt))
            history.Add(point);
        foreach (var patch in range.Changes)
        {
            point = WatchHistory.Apply(point, patch);
            history.Add(point);
        }
        if (point != null && range.Through is { } endAt && endAt > point.OccurredAt)
            history.Add(point with { OccurredAt = endAt });
        return history;
    }
}
