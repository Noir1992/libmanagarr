using System.Text.Json;
using LibManagarr.Api.Models;
using Microsoft.Data.Sqlite;

namespace LibManagarr.Api.Services;

// Patches replace changed counters, not whole libraries. A missing request count
// (Seerr unavailable) and a zero count are intentionally different states.
public sealed record WatchPatch(DateTimeOffset OccurredAt, WatchTotals? Library, UserWatchTotals[] Users,
    string[] Removed, int? Unmatched, bool Estimated);
public sealed record WatchTimeline(WatchPoint? Initial, List<WatchPatch> Changes, DateTimeOffset? Through);
public sealed record ItemChange(string User, string Key, PlaybackStatus? Before, PlaybackStatus? After);

internal sealed class WatchHistory(SqliteConnection db, SqliteTransaction transaction)
{
    internal const string Schema = """
        CREATE TABLE IF NOT EXISTS watch_events (
            id INTEGER PRIMARY KEY, at INTEGER NOT NULL, patch TEXT NOT NULL, items TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS watch_event_time ON watch_events(at,id);
        CREATE TABLE IF NOT EXISTS watch_checkpoints (
            at INTEGER PRIMARY KEY, payload TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS watch_seed_pending (before_at INTEGER PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS watch_head (
            id INTEGER PRIMARY KEY CHECK(id=1), observed INTEGER NOT NULL, payload TEXT NOT NULL);
        """;

    private SqliteCommand Command(string sql)
    {
        var cmd = db.CreateCommand();
        cmd.Transaction = transaction;
        cmd.CommandText = sql;
        return cmd;
    }

    private static long Stamp(DateTimeOffset time) => time.UtcTicks;
    private static DateTimeOffset Month(DateTimeOffset time) =>
        new(time.UtcDateTime.Year, time.UtcDateTime.Month, 1, 0, 0, 0, TimeSpan.Zero);

    public DateTimeOffset? LastObserved()
    {
        using var cmd = Command("SELECT observed FROM watch_head WHERE id=1");
        return cmd.ExecuteScalar() is long at ? new DateTimeOffset(at, TimeSpan.Zero) : null;
    }

    public void Clear()
    {
        using var cmd = Command("""
            DELETE FROM watch_events;
            DELETE FROM watch_checkpoints;
            DELETE FROM watch_seed_pending;
            DELETE FROM watch_head;
            """);
        cmd.ExecuteNonQuery();
    }

    public WatchPoint? Head()
    {
        using var cmd = Command("SELECT payload FROM watch_head WHERE id=1");
        return cmd.ExecuteScalar() is string json ? JsonSerializer.Deserialize<WatchPoint>(json) : null;
    }

    public void Migrate(CancellationToken token)
    {
        using var exists = Command("SELECT 1 FROM sqlite_master WHERE type='table' AND name='watch_points'");
        if (exists.ExecuteScalar() is null) return;
        // The entire conversion, including removal of the old table, is one transaction.
        using (var read = Command("SELECT payload FROM watch_points ORDER BY occurred_at,id"))
        using (var rows = read.ExecuteReader())
        {
            WatchPoint? previous = null;
            while (rows.Read())
            {
                token.ThrowIfCancellationRequested();
                var point = JsonSerializer.Deserialize<WatchPoint>(rows.GetString(0))!;
                Append(previous, point, [], preserve: true);
                previous = point;
            }
        }
        using var drop = Command("""
            INSERT INTO watch_seed_pending SELECT at FROM watch_events ORDER BY at,id LIMIT 1;
            DROP TABLE watch_points;
            """);
        drop.ExecuteNonQuery();
    }

    public DateTimeOffset? SeedBefore()
    {
        using var cmd = Command("SELECT before_at FROM watch_seed_pending");
        return cmd.ExecuteScalar() is long at ? new DateTimeOffset(at, TimeSpan.Zero) : null;
    }

    // The first migrated snapshot is authoritative. Remove any users only
    // present in the estimate when replay crosses into the measured series.
    public void FinishSeed(WatchPoint? estimated, DateTimeOffset boundary)
    {
        if (estimated != null)
        {
            Checkpoint(estimated, boundary);
            using var first = Command("SELECT patch FROM watch_events WHERE at=$at ORDER BY id LIMIT 1");
            first.Parameters.AddWithValue("$at", Stamp(boundary));
            var patch = JsonSerializer.Deserialize<WatchPatch>((string)first.ExecuteScalar()!)!;
            var removed = estimated.Users.Select(u => u.Id).Except(patch.Users.Select(u => u.Id)).ToArray();
            using var update = Command("UPDATE watch_events SET patch=$patch WHERE id=(SELECT id FROM watch_events WHERE at=$at ORDER BY id LIMIT 1)");
            update.Parameters.AddWithValue("$at", Stamp(boundary));
            update.Parameters.AddWithValue("$patch", JsonSerializer.Serialize(patch with { Removed = removed }));
            update.ExecuteNonQuery();
        }
        using var done = Command("DELETE FROM watch_seed_pending");
        done.ExecuteNonQuery();
    }

    public void Append(WatchPoint? previous, WatchPoint point, IReadOnlyList<ItemChange> items, bool preserve = false)
    {
        var before = previous?.Users.ToDictionary(u => u.Id) ?? [];
        var changed = point.Users.Where(u => !before.Remove(u.Id, out var old) || u != old).ToArray();
        var patch = new WatchPatch(point.OccurredAt, previous?.Library == point.Library ? null : point.Library,
            changed, before.Keys.ToArray(), previous?.Unmatched == point.Unmatched ? null : point.Unmatched, point.Estimated);
        bool hasChange = preserve || items.Count > 0 || patch.Library != null || changed.Length > 0 ||
            before.Count > 0 || patch.Unmatched != null || previous?.Estimated != point.Estimated;
        if (previous != null) Checkpoint(previous, point.OccurredAt);
        if (hasChange) Insert(patch, items);
        SaveHead(point, hasChange || previous != null && Month(previous.OccurredAt) != Month(point.OccurredAt));
    }

    public void Checkpoint(WatchPoint previous, DateTimeOffset now)
    {
        if (now < previous.OccurredAt) throw new InvalidOperationException("Watch timestamps must be chronological.");
        if (Month(previous.OccurredAt) == Month(now)) return;
        using var cmd = Command("INSERT OR IGNORE INTO watch_checkpoints(at,payload) VALUES($at,$payload)");
        cmd.Parameters.AddWithValue("$at", Stamp(Month(now)));
        cmd.Parameters.AddWithValue("$payload", JsonSerializer.Serialize(previous));
        cmd.ExecuteNonQuery();
    }

    public void Insert(WatchPatch patch, IReadOnlyList<ItemChange> items)
    {
        using var cmd = Command("INSERT INTO watch_events(at,patch,items) VALUES($at,$patch,$items)");
        cmd.Parameters.AddWithValue("$at", Stamp(patch.OccurredAt));
        cmd.Parameters.AddWithValue("$patch", JsonSerializer.Serialize(patch));
        cmd.Parameters.AddWithValue("$items", JsonSerializer.Serialize(items));
        cmd.ExecuteNonQuery();
    }

    private void SaveHead(WatchPoint point, bool changed)
    {
        using var cmd = Command(changed
            ? "INSERT OR REPLACE INTO watch_head(id,observed,payload) VALUES(1,$at,$payload)"
            : "UPDATE watch_head SET observed=$at WHERE id=1");
        cmd.Parameters.AddWithValue("$at", Stamp(point.OccurredAt));
        if (changed) cmd.Parameters.AddWithValue("$payload", JsonSerializer.Serialize(point));
        cmd.ExecuteNonQuery();
    }

    public static WatchPoint Apply(WatchPoint? state, WatchPatch patch)
    {
        var users = state?.Users.ToDictionary(u => u.Id) ?? [];
        foreach (var id in patch.Removed) users.Remove(id);
        foreach (var user in patch.Users) users[user.Id] = user;
        return new(patch.OccurredAt, patch.Library ?? state!.Library, users.Values.ToArray(),
            patch.Unmatched ?? state!.Unmatched, patch.Estimated);
    }

    public WatchTimeline Read(DateTimeOffset? start, DateTimeOffset? end, CancellationToken token)
    {
        if (LastObserved()?.UtcTicks is not long last) return new(null, [], null);
        long from = start?.UtcTicks ?? 0;
        long to = Math.Min(end?.UtcTicks ?? last, last);
        if (to < from) return new(null, [], null);
        using var checkpoint = Command("SELECT at,payload FROM watch_checkpoints WHERE at <= $from ORDER BY at DESC LIMIT 1");
        checkpoint.Parameters.AddWithValue("$from", from);
        WatchPoint? initial = null;
        long cursor = 0;
        using (var reader = checkpoint.ExecuteReader())
        {
            if (reader.Read())
            {
                cursor = reader.GetInt64(0);
                initial = JsonSerializer.Deserialize<WatchPoint>(reader.GetString(1));
            }
        }
        using var cmd = Command("SELECT at,patch FROM watch_events WHERE at BETWEEN $cursor AND $to ORDER BY at,id");
        cmd.Parameters.AddWithValue("$cursor", cursor);
        cmd.Parameters.AddWithValue("$to", to);
        using var rows = cmd.ExecuteReader();
        List<WatchPatch> changes = [];
        while (rows.Read())
        {
            token.ThrowIfCancellationRequested();
            var patch = JsonSerializer.Deserialize<WatchPatch>(rows.GetString(1))!;
            if (rows.GetInt64(0) < from) initial = Apply(initial, patch);
            else changes.Add(patch);
        }
        if (initial != null) initial = initial with { OccurredAt = start!.Value };
        return new(initial, changes, new DateTimeOffset(to, TimeSpan.Zero));
    }
}
