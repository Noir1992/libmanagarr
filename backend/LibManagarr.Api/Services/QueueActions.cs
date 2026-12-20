using System.Collections.Concurrent;
using System.Net;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using Microsoft.Extensions.Caching.Memory;

namespace LibManagarr.Api.Services;

public sealed class QueueActionException(string code) : Exception(code);

// Bind a short-lived preview to the original connection, affected queue rows and checked files.
public sealed class QueueActions(ArrQueueClient client, ISettingsService settings, QueueSnapshotCache cache,
    QueueUpdateSignals signals, ArrEvents events, IMemoryCache memory, TimeProvider clock) : BackgroundService
{
    private sealed record Draft(ArrApplicationKind Kind, ArrInstanceSettings Instance, QueueEntry[] Rows,
        QueueEntry[] Selected, QueueImport? Import)
    {
        public string[] RemovalPaths { get; set; } = [];
        public Guid Generation { get; set; }
        public string? Download => Rows[0].DownloadId;
        public string Key => $"{Kind}:{Instance.Id}:{(Download is null ? $"q{Rows[0].QueueId}" : $"d{Download.ToUpperInvariant()}")}";
        public QueuePreview Preview(Guid token) => new(token, Selected.Select(r => r.QueueId).ToArray(),
            Rows, Download is null, Import?.Describe() ?? [],
            FileNames: RemovalPaths.Select(path => Path.GetFileName(path.Replace('\\', '/'))).ToArray());
    }

    private sealed class Job(Draft draft, int? id, int baseline, DateTimeOffset started)
    {
        public Draft Draft => draft;
        public int? Id { get; set; } = id;
        public int Baseline => baseline;
        public DateTimeOffset Started => started;
        public int Checks { get; set; }
    }

    private readonly ConcurrentDictionary<string, Guid> busy = new();
    private readonly ConcurrentDictionary<Guid, Job> jobs = new();
    private static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(15);

    private async Task<ArrInstanceSettings> ResolveAsync(ArrApplicationKind kind, string id, CancellationToken token)
    {
        var snapshot = await settings.GetSnapshotAsync(token);
        var instances = kind switch
        {
            ArrApplicationKind.Radarr => snapshot.RadarrInstances,
            ArrApplicationKind.Sonarr => snapshot.SonarrInstances,
            _ => throw new QueueActionException("invalid")
        };
        return instances.SingleOrDefault(i => i.Id == id) ?? throw new QueueActionException("changed");
    }

    private static bool SameDownload(QueueEntry row, QueueEntry other) => row.DownloadId is null
        ? row.QueueId == other.QueueId
        : string.Equals(row.DownloadId, other.DownloadId, StringComparison.OrdinalIgnoreCase);

    private static bool SameRow(QueueEntry a, QueueEntry b) => a.QueueId == b.QueueId && a.DownloadId == b.DownloadId
        && a.DownloadClient == b.DownloadClient && a.Details.TrackedDownloadState == b.Details.TrackedDownloadState
        && a.PendingRelease == b.PendingRelease && a.MediaId == b.MediaId && a.EpisodeId == b.EpisodeId
        && a.SeasonNumber == b.SeasonNumber && a.EpisodeNumber == b.EpisodeNumber && a.MediaTitle == b.MediaTitle
        && a.ReleaseTitle == b.ReleaseTitle && a.Size == b.Size && a.State == b.State && a.Details.Status == b.Details.Status;

    public async Task GrabAsync(QueueGrab request, CancellationToken token)
    {
        var kind = request.Application;
        var instance = await ResolveAsync(kind, request.InstanceId, token);
        var state = cache.StateFor(kind, instance);
        if (state is null || state.Connection.Id != request.ConnectionId) throw new QueueActionException("changed");
        var row = state.Entries.SingleOrDefault(r => r.QueueId == request.QueueId);
        if (row is not { PendingRelease: true, State: "delayed", ReleaseTitle: not null } || row.ReleaseTitle != request.ReleaseTitle)
            throw new QueueActionException("changed");

        Draft draft = new(kind, instance, [row], [row], null);
        if (!busy.TryAdd(draft.Key, Guid.NewGuid())) throw new QueueActionException("busy");
        try
        {
            // ARR may still list the pending release briefly after accepting a grab.
            var key = ("grab", state.Connection.Id, row.QueueId);
            if (state.Connection.IsUncertain(row)) throw new QueueActionException("grabFailed");
            if (memory.Get<QueueEntry>(key) is { } previous && SameRow(previous, row))
                throw new QueueActionException("busy");
            var before = await ValidateAsync(draft, token);
            // A settings save can repoint the instance while the queue GET was running.
            await ValidateConnectionAsync(draft, token);
            Invalidate(draft);
            try
            {
                await client.GrabAsync(instance, row.QueueId, CancellationToken.None);
            }
            catch (Exception ex) when (ex is OperationCanceledException or HttpRequestException)
            {
                // A definite client error rejected the request. A lost response may have started it.
                if (ex is HttpRequestException { StatusCode: >= HttpStatusCode.BadRequest and < HttpStatusCode.InternalServerError
                    and not HttpStatusCode.RequestTimeout })
                    throw new QueueActionException("grabFailed");
                state.Connection.MarkUncertain(row);
                var fresh = await client.GetQueueAsync(kind, instance, CancellationToken.None);
                // Sonarr and Radarr give a grabbed download a different queue ID than its pending release,
                // so correlate by release and media instead. The download must be absent before our POST.
                var tracked = fresh.Entries.Any(r => r.DownloadId is not null && r.ReleaseTitle == row.ReleaseTitle
                    && r.MediaId == row.MediaId && r.EpisodeId == row.EpisodeId && !before.Downloads.ContainsKey(r.DownloadId));
                if (!tracked) throw new QueueActionException("grabFailed");
            }
            memory.Set(key, row, TimeSpan.FromSeconds(30));
        }
        finally
        {
            busy.TryRemove(draft.Key, out _);
            signals.Request(kind, instance.Id);
        }
    }

    public async Task<InstancePreview> PreviewAsync(QueueSelection selection, CancellationToken token)
    {
        if (selection.Action is not ("import" or "cancel") || selection.QueueIds is not { Length: > 0 })
            throw new QueueActionException("invalid");
        var kind = selection.Application;
        bool series = kind == ArrApplicationKind.Sonarr;
        var instance = await ResolveAsync(kind, selection.InstanceId, token);
        var cached = cache.StateFor(kind, instance);
        var snapshot = await client.GetQueueAsync(kind, instance, token);
        var remaining = selection.QueueIds.ToHashSet();
        var byId = snapshot.Entries.ToDictionary(r => r.QueueId);
        var downloads = snapshot.Entries.Where(r => r.DownloadId is not null).ToLookup(r => r.DownloadId!, StringComparer.OrdinalIgnoreCase);
        var known = cached?.Entries.ToDictionary(r => r.QueueId);
        List<QueuePreview> groups = [];
        ImportOptions? options = null;
        while (remaining.Count > 0)
        {
            int id = remaining.First();
            var row = byId.GetValueOrDefault(id);
            QueueEntry[] rows = row switch
            {
                null => [],
                { DownloadId: null } => [row],
                _ => downloads[row.DownloadId].ToArray()
            };
            QueueEntry[] selected = rows.Where(r => remaining.Remove(r.QueueId)).ToArray();
            remaining.Remove(id);
            int[] ids = row is null ? [id] : selected.Select(r => r.QueueId).ToArray();
            try
            {
                if (row is null || cached is null || cached.Stale || selected.Any(r => !known!.TryGetValue(r.QueueId, out var c) || !SameRow(c, r)))
                {
                    signals.Request(kind, instance.Id);
                    throw new QueueActionException("changed");
                }
                if (rows.Any(r => r.DownloadClient != row.DownloadClient))
                    throw new QueueActionException("ambiguous");
                QueueImport? import = null;
                if (selection.Action == "import")
                {
                    if (row.DownloadId is null) throw new QueueActionException("missingId");
                    var files = await client.FilesAsync(instance, row.DownloadId, token);
                    if (files.Length == 0) throw new QueueActionException("emptyFiles");
                    options ??= await client.OptionsAsync(instance, series, token);
                    import = new(client, instance, row.DownloadId, series, options, files);
                }
                else if (row.DownloadId is null && (!row.PendingRelease || row.MediaId is not > 0
                    || series && row.EpisodeId is not > 0 || row.ReleaseTitle is null))
                    throw new QueueActionException("ambiguous");
                Draft draft = new(kind, instance, rows, selected, import);
                if (busy.ContainsKey(draft.Key)) throw new QueueActionException("busy");
                draft.Generation = Generation(draft.Key);
                if (import is null && row.DownloadId is not null && row.Details.Status == "completed")
                    draft.RemovalPaths = await RemovalPathsAsync(instance, row.DownloadId, token);
                groups.Add(Store(draft));
            }
            catch (Exception ex) when (!token.IsCancellationRequested)
            {
                groups.Add(new(null, ids, rows, row?.PendingRelease ?? false, [],
                    ex is QueueActionException ? ex.Message : "unavailable"));
            }
        }
        return new(groups.ToArray(), options);
    }

    // ARR only exposes individual file names once the download is readable. Otherwise show the queue release.
    private async Task<string[]> RemovalPathsAsync(ArrInstanceSettings instance, string downloadId, CancellationToken token)
    {
        try
        {
            var files = await client.FilesAsync(instance, downloadId, token, includeExisting: true);
            return files.Select(file => file["path"]!.ToString()).Order(StringComparer.Ordinal).ToArray();
        }
        catch (Exception ex) when (!token.IsCancellationRequested && ex is HttpRequestException or OperationCanceledException or System.Text.Json.JsonException)
        {
            return [];
        }
    }

    private QueuePreview Store(Draft draft)
    {
        Guid id = Guid.NewGuid();
        memory.Set(id, draft, Lifetime);
        return draft.Preview(id);
    }

    // A confirmation also invalidates older previews of the same download in other browser tabs.
    private Guid Generation(string key) => memory.Get<Guid>(("generation", key));

    private Draft Get(Guid id)
    {
        if (memory.Get<Draft>(id) is not { } draft || Generation(draft.Key) != draft.Generation)
            throw new QueueActionException("changed");
        return draft;
    }

    private void Invalidate(Draft draft) => memory.Set(("generation", draft.Key), Guid.NewGuid(), Lifetime + Lifetime);

    public async Task<QueueOption[]> EpisodesAsync(Guid id, int seriesId, CancellationToken token)
    {
        var draft = Get(id);
        await ValidateConnectionAsync(draft, token);
        return await (draft.Import ?? throw new QueueActionException("invalid")).EpisodesAsync(seriesId, token);
    }

    private async Task ValidateConnectionAsync(Draft draft, CancellationToken token)
    {
        var instance = await ResolveAsync(draft.Kind, draft.Instance.Id, token);
        if (instance.BaseUrl != draft.Instance.BaseUrl || instance.ApiKey != draft.Instance.ApiKey
            || instance.Name != draft.Instance.Name || cache.StateFor(draft.Kind, instance) is not { Stale: false })
            throw new QueueActionException("changed");
    }

    private async Task<ArrQueueSnapshot> ValidateAsync(Draft draft, CancellationToken token)
    {
        await ValidateConnectionAsync(draft, token);
        var instance = draft.Instance;
        var snapshot = await client.GetQueueAsync(draft.Kind, instance, token);
        var current = snapshot.Entries.Where(r => SameDownload(draft.Rows[0], r)).ToArray();
        if (current.Length != draft.Rows.Length || draft.Rows.Any(r => !current.Any(c => SameRow(c, r))))
        {
            signals.Request(draft.Kind, instance.Id);
            throw new QueueActionException("changed");
        }
        return snapshot;
    }

    public async Task<QueuePreview> RecheckAsync(Guid id, ImportEdit[] edits, CancellationToken token)
    {
        var draft = Get(id);
        var import = draft.Import ?? throw new QueueActionException("invalid");
        if (!busy.TryAdd(draft.Key, id)) throw new QueueActionException("busy");
        try
        {
            Get(id);
            await ValidateAsync(draft, token);
            await import.EnsureCurrentAsync(token);
            await import.RecheckAsync(edits, token);
            memory.Remove(id);
            return Store(draft);
        }
        finally { busy.TryRemove(draft.Key, out _); }
    }

    public QueueOutcome Status(Guid id) => memory.Get<QueueOutcome>(("status", id)) ?? throw new QueueActionException("changed");

    private QueueOutcome Save(Guid id, QueueOutcome result) => memory.Set(("status", id), result, Lifetime);

    public async Task<QueueOutcome> ConfirmAsync(Guid id, QueueConfirmation confirmation, CancellationToken token)
    {
        var draft = Get(id);
        if (!busy.TryAdd(draft.Key, id)) throw new QueueActionException("busy");
        bool tracking = false;
        try
        {
            Get(id);
            memory.Remove(id);
            if (draft.Import is null)
            {
                if (confirmation.RemoveFromClient && draft.RemovalPaths.Length > 0)
                {
                    await ValidateConnectionAsync(draft, token);
                    var current = await RemovalPathsAsync(draft.Instance, draft.Download!, token);
                    if (!draft.RemovalPaths.SequenceEqual(current)) throw new QueueActionException("changed");
                }
                await ValidateAsync(draft, token);
                Invalidate(draft);
                return Save(id, await CancelAsync(draft, confirmation));
            }

            draft.Import.Validate();
            if (confirmation.ImportMode is not ("auto" or "copy" or "move")) throw new QueueActionException("invalid");
            await ValidateConnectionAsync(draft, token);
            await draft.Import.EnsureCurrentAsync(token);
            var history = await client.HistoryAsync(draft.Instance, draft.Download!, token);
            int baseline = history.Select(h => h["id"]!.GetValue<int>()).DefaultIfEmpty().Max();
            await ValidateAsync(draft, token);
            Invalidate(draft);
            var submitted = clock.GetUtcNow();
            int? commandId;
            try
            {
                // Once sent, the browser closing must not cancel monitoring or cause a second submission.
                var command = await client.SendAsync(draft.Instance, "command", CancellationToken.None,
                    new { name = "ManualImport", files = draft.Import.Checked.Values, confirmation.ImportMode });
                commandId = command["id"]?.GetValue<int>();
            }
            catch (HttpRequestException ex) when ((int?)ex.StatusCode is >= 400 and < 500 and not 408)
            {
                throw new QueueActionException("failed");
            }
            catch (Exception) { commandId = null; } // Lost acknowledgement. Reconcile against ARR before allowing retry.
            var result = Save(id, new("running", [], commandId));
            tracking = true;
            jobs[id] = new(draft, commandId, baseline, submitted);
            return result;
        }
        finally
        {
            if (!tracking) busy.TryRemove(draft.Key, out _);
        }
    }

    private async Task<QueueOutcome> CancelAsync(Draft draft, QueueConfirmation confirmation)
    {
        bool clientDownload = draft.Download is not null;
        bool search = clientDownload && confirmation.Blocklist && confirmation.Search;
        static string Flag(bool value) => value ? "true" : "false";
        string route = $"queue/{draft.Selected[0].QueueId}?removeFromClient={Flag(clientDownload && confirmation.RemoveFromClient)}"
            + $"&blocklist={Flag(confirmation.Blocklist)}&skipRedownload={Flag(!search)}";
        try
        {
            await client.SendAsync(draft.Instance, route, CancellationToken.None, delete: true);
        }
        catch (Exception ex) when (ex is OperationCanceledException or HttpRequestException)
        {
            var fresh = await client.GetQueueAsync(draft.Kind, draft.Instance, CancellationToken.None);
            if (fresh.Entries.Any(r => SameDownload(draft.Rows[0], r))) return new("failed", []);
        }
        finally { signals.Request(draft.Kind, draft.Instance.Id); }
        return new("success", draft.Selected.Select(r => r.QueueId).ToArray());
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using PeriodicTimer timer = new(TimeSpan.FromSeconds(2), clock);
        while (await timer.WaitForNextTickAsync(stoppingToken))
            await Parallel.ForEachAsync(jobs.ToArray(), new ParallelOptions { CancellationToken = stoppingToken, MaxDegreeOfParallelism = 8 },
                async (pair, token) => await PollAsync(pair.Key, pair.Value, token));
    }

    private async Task PollAsync(Guid id, Job job, CancellationToken token)
    {
        Draft draft = job.Draft;
        QueueOutcome outcome;
        try
        {
            if (job.Id is null)
            {
                job.Id = await client.FindImportAsync(draft.Instance, draft.Download!, draft.Import!.Checked.Values, job.Started, token);
            }
            if (job.Id is int commandId)
            {
                var command = await client.SendAsync(draft.Instance, $"command/{commandId}", token);
                var state = command["status"]?.ToString().ToLowerInvariant();
                if (state is "queued" or "started" or "running")
                {
                    Save(id, new("running", [], commandId));
                    return;
                }
                if (state != "completed" || command["result"]?.ToString().ToLowerInvariant() is "unsuccessful" or "failed")
                {
                    Finish(id, draft, new("failed", [], commandId));
                    return;
                }
            }
            var history = await client.HistoryAsync(draft.Instance, draft.Download!, token);
            outcome = draft.Import!.Result(history, job.Baseline, draft.Selected, job.Id);
            if (outcome.State != "success" && ++job.Checks < (job.Id.HasValue ? 3 : 15)) return;
        }
        catch (Exception) when (!token.IsCancellationRequested)
        {
            if (clock.GetUtcNow() - job.Started < TimeSpan.FromMinutes(5)) return;
            outcome = new("unconfirmed", [], job.Id);
        }
        Finish(id, draft, outcome);
    }

    private void Finish(Guid id, Draft draft, QueueOutcome outcome)
    {
        Save(id, outcome);
        jobs.TryRemove(id, out _);
        busy.TryRemove(draft.Key, out _);
        signals.Request(draft.Kind, draft.Instance.Id);
        events.Request(draft.Kind, draft.Instance.Id);
    }
}
