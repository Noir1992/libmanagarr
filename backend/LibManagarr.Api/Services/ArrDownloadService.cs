using System.Text.Json;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class ArrDownloadService(SqliteDownloadStore store, ISettingsService settingsService,
    SymlinkChangeHub changes, TimeProvider clock)
{
    public async Task ObserveAsync(ArrApplicationKind kind, string instanceId, JsonElement payload, CancellationToken token)
    {
        ArrDownloadEvent? change = ArrDownloadEvent.Parse(kind, payload);
        if (change is null) return;
        using IDisposable settingsLease = await settingsService.BeginUpdateAsync(token);
        AppSettings settings = await settingsService.GetSnapshotAsync(token);
        // Settings can have changed after authentication, including deletion of this instance.
        if (!Exists(settings, kind, instanceId)) return;
        var files = Files(settings, kind, instanceId);
        DateTimeOffset now = clock.GetUtcNow();
        bool changed = await store.UpdateAsync(kind, instanceId, rows =>
        {
            bool updated = Apply(rows, change, files, now);
            return Reconcile(rows, files) || updated;
        }, now, token);
        if (changed) changes.Publish("library");
    }

    public async Task<IReadOnlyDictionary<int, DownloadActivity>> GetAsync(ArrApplicationKind kind, string instanceId,
        AppSettings settings, CancellationToken token)
    {
        var files = Files(settings, kind, instanceId);
        DateTimeOffset now = clock.GetUtcNow();
        return await store.UpdateAsync<IReadOnlyDictionary<int, DownloadActivity>>(kind, instanceId, rows =>
        {
            if (!Exists(settings, kind, instanceId)) { rows.Clear(); return new Dictionary<int, DownloadActivity>(); }
            Reconcile(rows, files);
            HashSet<int> known = files.Keys.Select(key => key.Media).ToHashSet();
            return rows.Where(row => row.State != "removed" && known.Contains(row.MediaId))
                .GroupBy(row => row.MediaId).Select(group => new { group.Key, Activity = Aggregate(group, now) })
                .Where(entry => entry.Activity is not null).ToDictionary(entry => entry.Key, entry => entry.Activity!);
        }, now, token);
    }

    public Task ClearAsync(ArrApplicationKind kind, string instanceId, CancellationToken token) =>
        store.UpdateAsync(kind, instanceId, rows => { rows.Clear(); return true; }, clock.GetUtcNow(), token);

    public async Task<IReadOnlyDictionary<(int Series, int Episode), DownloadActivity>> GetEpisodesAsync(
        string instanceId, AppSettings settings, CancellationToken token)
    {
        var files = Files(settings, ArrApplicationKind.Sonarr, instanceId);
        DateTimeOffset now = clock.GetUtcNow();
        return await store.UpdateAsync<IReadOnlyDictionary<(int Series, int Episode), DownloadActivity>>(
            ArrApplicationKind.Sonarr, instanceId, rows =>
            {
                if (!Exists(settings, ArrApplicationKind.Sonarr, instanceId)) return new Dictionary<(int, int), DownloadActivity>();
                Reconcile(rows, files);
                return rows.Where(row => row.State != "removed" && files.ContainsKey((row.MediaId, row.EpisodeId)))
                    .GroupBy(row => (row.MediaId, row.EpisodeId)).Select(group => new { group.Key, Activity = Aggregate(group, now) })
                    .Where(entry => entry.Activity is not null).ToDictionary(entry => entry.Key, entry => entry.Activity!);
            }, now, token);
    }

    public Task<HashSet<string>> GetActiveKeysAsync(ArrApplicationKind kind, string instanceId, CancellationToken token) =>
        store.UpdateAsync(kind, instanceId, rows => rows.Where(row => IsPending(row) && row.DownloadId is not null)
            .Select(row => row.Key).ToHashSet(), clock.GetUtcNow(), token);

    public async Task ReconcileQueueAsync(ArrApplicationKind kind, ArrInstanceSettings checkedInstance,
        IReadOnlySet<string> checkedKeys, IReadOnlySet<string> queuedDownloadIds, CancellationToken token)
    {
        using IDisposable settingsLease = await settingsService.BeginUpdateAsync(token);
        AppSettings settings = await settingsService.GetSnapshotAsync(token);
        ArrInstanceSettings? current = (kind == ArrApplicationKind.Sonarr ? settings.SonarrInstances : settings.RadarrInstances)
            .Find(instance => instance.Id == checkedInstance.Id);
        // A response from a deleted or reconfigured instance cannot settle current observations.
        if (current is null || current.BaseUrl != checkedInstance.BaseUrl || current.ApiKey != checkedInstance.ApiKey) return;
        DateTimeOffset now = clock.GetUtcNow();
        var files = Files(settings, kind, current.Id);
        bool changed = await store.UpdateAsync(kind, current.Id, rows =>
        {
            bool updated = Reconcile(rows, files);
            foreach (DownloadObservation row in rows.Where(row => IsPending(row) && checkedKeys.Contains(row.Key) && row.DownloadId is not null))
            {
                if (queuedDownloadIds.Contains(row.DownloadId!))
                {
                    row.QueueMissingSince = null;
                    updated |= now - row.ObservedAt >= TimeSpan.FromHours(24);
                    row.ObservedAt = now;
                    continue;
                }
                row.QueueMissingSince ??= now;
                // Allow ARR time to populate its queue and deliver an import webhook. A single
                // absent response never settles a download, nor does an HTTP/parse failure.
                if (now - row.StartedAt < TimeSpan.FromSeconds(90) || now - row.QueueMissingSince < TimeSpan.FromSeconds(30)) continue;
                row.State = "inactive";
                row.ObservedAt = now;
                updated = true;
            }
            return updated;
        }, now, token);
        if (changed) changes.Publish("library");
    }

    private static bool IsPending(DownloadObservation row) => row.State is "loading" or "manualIntervention";

    private static bool Apply(List<DownloadObservation> rows, ArrDownloadEvent change,
        Dictionary<(int Media, int Episode), FileObservation> files, DateTimeOffset now)
    {
        if (change.Type is "SeriesDelete" or "MovieDelete")
        {
            foreach (DownloadObservation row in rows.Where(row => row.MediaId == change.MediaId)) row.State = "removed";
            return true;
        }
        if (change.Type is "EpisodeFileDelete" or "MovieFileDelete")
        {
            // Removing an old upgrade file must never cancel the replacement download.
            foreach (DownloadObservation row in rows.Where(row => row.MediaId == change.MediaId
                && row.State is "completed" or "upgraded" && row.FileId.HasValue && change.FileIds.Contains(row.FileId.Value)))
                row.State = "removed";
            return true;
        }
        bool changed = false;
        string hash = change.Fingerprint;
        foreach (int episode in change.EpisodeIds)
        {
            string key = JsonSerializer.Serialize(new { change.MediaId, Episode = episode, Attempt = change.DownloadId ?? "uncorrelated:" + hash });
            DownloadObservation? row = rows.Find(value => value.Key == key);
            if (row is not null && (row.State == "removed" || (row.State == "inactive" && change.Type != "Download") || !row.Deliveries.Add(hash))) continue;
            if (row is null)
            {
                row = new() { Key = key, MediaId = change.MediaId, EpisodeId = episode, DownloadId = change.DownloadId,
                    StartedAt = now, ObservedAt = now, BaselineFile = files.GetValueOrDefault((change.MediaId, episode))?.Identity };
                row.Deliveries.Add(hash);
                // A just-imported file is a better baseline than a snapshot predating that import.
                DownloadObservation? imported = rows.Where(value => value.MediaId == change.MediaId && value.EpisodeId == episode
                    && value.State is "completed" or "upgraded" && value.FileId.HasValue).MaxBy(value => value.ObservedAt);
                if (imported is not null && imported.ObservedAt > (files.GetValueOrDefault((change.MediaId, episode))?.At ?? DateTimeOffset.MinValue))
                    row.BaselineFile = "id:" + imported.FileId;
                rows.Add(row);
            }
            if (change.Type == "Download")
            {
                // Import-complete can omit isUpgrade. Never downgrade an already known upgrade.
                row.State = change.IsUpgrade == true || row.State == "upgraded" ? "upgraded" : "completed";
                if (change.FileIds.Length == 1) row.FileId = change.FileIds[0];
                row.ObservedAt = now;
                changed = true;
            }
            else if (row.State is not ("completed" or "upgraded"))
            {
                if (change.Type == "Grab" && row.State == "manualIntervention") continue;
                row.State = change.Type == "ManualInteractionRequired" ? "manualIntervention" : "loading";
                row.ObservedAt = now;
                changed = true;
            }
        }
        return changed;
    }

    private static bool Reconcile(List<DownloadObservation> rows, Dictionary<(int Media, int Episode), FileObservation> files)
    {
        bool changed = false;
        foreach (DownloadObservation row in rows.Where(row => row.State is "loading" or "manualIntervention"))
        {
            FileObservation? current = files.GetValueOrDefault((row.MediaId, row.EpisodeId));
            if (current?.Identity is null or "missing" || current.At < row.StartedAt || row.BaselineFile is null
                || current.Identity == row.BaselineFile) continue;
            bool ambiguous = rows.Any(other => other != row && other.MediaId == row.MediaId && other.EpisodeId == row.EpisodeId
                && other.State is "loading" or "manualIntervention");
            if (ambiguous) continue;
            // A correlated import for an older/different attempt cannot prove this attempt finished.
            bool anotherImport = rows.Any(other => other != row && other.MediaId == row.MediaId && other.EpisodeId == row.EpisodeId
                && other.FileId == current.Id && other.DownloadId is not null && other.DownloadId != row.DownloadId);
            if (anotherImport) continue;
            row.State = row.BaselineFile == "missing" ? "completed" : "upgraded";
            row.FileId = current.Id;
            row.ObservedAt = current.At;
            changed = true;
        }
        return changed;
    }

    private static DownloadActivity? Aggregate(IEnumerable<DownloadObservation> rows, DateTimeOffset now)
    {
        DownloadObservation[] pending = rows.Where(row => row.State is "loading" or "manualIntervention").ToArray();
        DownloadObservation[] fresh = pending.Where(row => now - row.ObservedAt < TimeSpan.FromHours(24)).ToArray();
        DownloadObservation selected;
        if (fresh.Length > 0)
        {
            selected = fresh.OrderByDescending(row => row.State == "manualIntervention").ThenByDescending(row => row.ObservedAt).First();
            return new(selected.State, selected.ObservedAt, selected.DownloadId is not null);
        }
        if (pending.Length > 0)
        {
            selected = pending.MaxBy(row => row.ObservedAt)!;
            return new("stale", selected.ObservedAt, selected.DownloadId is not null);
        }
        selected = rows.OrderByDescending(row => row.StartedAt).ThenByDescending(row => row.ObservedAt)
            .ThenByDescending(row => row.State == "upgraded").First();
        if (selected.State == "inactive") return null;
        // Uncorrelated import-complete and single-file notifications can describe the same file.
        if (selected.FileId.HasValue && rows.Any(row => row.State == "upgraded" && row.EpisodeId == selected.EpisodeId && row.FileId == selected.FileId))
            return new("upgraded", selected.ObservedAt, selected.DownloadId is not null);
        return new(selected.State, selected.ObservedAt, selected.DownloadId is not null);
    }

    private static bool Exists(AppSettings settings, ArrApplicationKind kind, string id) =>
        (kind == ArrApplicationKind.Sonarr ? settings.SonarrInstances : settings.RadarrInstances).Any(instance => instance.Id == id);

    private sealed record FileObservation(string? Identity, int? Id, DateTimeOffset At);

    private static Dictionary<(int Media, int Episode), FileObservation> Files(AppSettings settings, ArrApplicationKind kind, string id)
    {
        Dictionary<(int, int), FileObservation> result = [];
        if (kind == ArrApplicationKind.Radarr)
        {
            RadarrInstanceSnapshot? snapshot = settings.RadarrSnapshots.Find(value => value.InstanceId == id);
            if (snapshot is not null)
                foreach (RadarrMovieSnapshot movie in snapshot.Movies)
                    result[(movie.MovieId, 0)] = File(movie.HasFile, movie.File, snapshot.SyncedAt);
        }
        else
        {
            SonarrInstanceSnapshot? snapshot = settings.SonarrSnapshots.Find(value => value.InstanceId == id);
            if (snapshot is not null)
                foreach (SonarrSeriesSnapshot series in snapshot.Series)
                    foreach (SonarrEpisodeSnapshot episode in series.Seasons.SelectMany(season => season.Episodes))
                        result[(series.SeriesId, episode.EpisodeId)] = File(episode.HasFile, episode.File,
                            snapshot.SeriesSyncTimes.GetValueOrDefault(series.SeriesId, snapshot.SyncedAt));
        }
        return result;
    }

    private static FileObservation File(bool hasFile, MediaFileSnapshot file, DateTimeOffset at)
    {
        if (!hasFile) return new("missing", null, at);
        string? identity = null;
        if (file.Id.HasValue) identity = "id:" + file.Id;
        // SourceVersion alone may change on a rename; only a file id proves replacement here.
        return new(identity, file.Id, at);
    }
}
