using Microsoft.AspNetCore.Http;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class SnapshotSyncService(
    ISettingsService settingsService,
    IHistoryStore historyStore,
    SonarrClient sonarrClient,
    RadarrClient radarrClient,
    SymlinkMatchingRequests symlinkMatching,
    ILogger<SnapshotSyncService> logger,
    ActivityRegistry activities)
    : ISnapshotSyncService
{
    private static readonly SemaphoreSlim SyncLock = new(1, 1);

    public async Task<SyncInstanceResult> SyncAsync(
        SyncInstanceRequest request,
        CancellationToken cancellationToken)
    {
        using var activity = activities.EnqueueSync(request.Kind, request.InstanceId);
        await SyncLock.WaitAsync(cancellationToken);
        try
        {
            // Let any settings writer that passed its busy check finish before reading the connection.
            AppSettings settings;
            using (await settingsService.BeginUpdateAsync(cancellationToken))
                settings = await settingsService.GetAsync(cancellationToken);
            activity.MarkRunning();

            SyncInstanceResult result = request.Kind switch
            {
                ArrApplicationKind.Sonarr => await SyncSonarrAsync(request.InstanceId, settings, cancellationToken),
                ArrApplicationKind.Radarr => await SyncRadarrAsync(request.InstanceId, settings, cancellationToken),
                _ => throw new ApiProblemException(
                    StatusCodes.Status400BadRequest,
                    "Invalid application kind",
                    "Unsupported Arr application kind.")
            };

            return result;
        }
        finally
        {
            SyncLock.Release();
        }
    }

    private async Task<SyncInstanceResult> SyncSonarrAsync(
        string instanceId,
        AppSettings settings,
        CancellationToken cancellationToken)
    {
        ArrInstanceSettings? instance = settings.SonarrInstances.FirstOrDefault(
            currentInstance => currentInstance.Id == instanceId);

        if (instance is null)
        {
            logger.LogWarning("Sonarr instance {InstanceId} was not found for snapshot sync.", instanceId);
            throw new ApiProblemException(
                StatusCodes.Status404NotFound,
                "Sonarr instance not found",
                $"No Sonarr instance exists for id '{instanceId}'.");
        }

        logger.LogInformation("Starting Sonarr snapshot sync for instance {InstanceName}.", instance.Name);
        SonarrInstanceSnapshot? previousSnapshot = settings.SonarrSnapshots.FirstOrDefault(instance.CanResume);
        bool hasSonarrLibraryHistory = await historyStore.HasLibraryHistoryAsync(
            ArrApplicationKind.Sonarr,
            instanceId,
            cancellationToken);
        IReadOnlyList<LibraryChangeHistoryEntry> raw = await historyStore.GetLibraryHistoryEventsAsync(ArrApplicationKind.Sonarr, cancellationToken);
        bool backfill = raw.Any(e => e.InstanceId == instanceId && e.NeedsHistoryBackfill);
        SonarrInstanceSnapshot snapshot = await sonarrClient.FetchSnapshotAsync(instance, cancellationToken);
        DateTimeOffset historyStart = previousSnapshot?.LastFullSyncAt ?? previousSnapshot?.SyncedAt ?? GetSonarrBootstrapDate(snapshot);
        if (!hasSonarrLibraryHistory || backfill)
        {
            historyStart = backfill ? DateTimeOffset.UnixEpoch : GetSonarrBootstrapDate(snapshot);
        }
        IReadOnlyList<SonarrHistoryResource> historyResources = await sonarrClient.FetchHistorySinceAsync(
            instance,
            historyStart,
            cancellationToken);
        historyResources = historyResources.Where(history => history.Date <= snapshot.SyncedAt && (backfill || history.SeriesId is not int id
            || previousSnapshot?.SeriesSyncTimes.TryGetValue(id, out DateTimeOffset alreadySynced) != true
            || history.Date > alreadySynced)).ToArray();
        await PersistSonarrSnapshotAsync(instance, previousSnapshot, snapshot, historyResources, cancellationToken, backfill);

        logger.LogInformation(
            "Completed Sonarr snapshot sync for instance {InstanceName} with {ItemCount} items.",
            instance.Name,
            snapshot.Series.Count);

        // The specials of this instance may have moved, so the candidate search is asked for it — but
        // only asked, because the search must not run inside the sync lock.
        symlinkMatching.Request();

        return new SyncInstanceResult
        {
            Message = "Sonarr data synchronized.",
            SyncedAt = snapshot.SyncedAt,
            ItemCount = snapshot.Series.Count
        };
    }

    /// <summary>Refreshes one series through the same persistence pipeline as a full sync.</summary>
    public Task<SyncInstanceResult> SyncSonarrSeriesAsync(string instanceId, int seriesId, CancellationToken cancellationToken) =>
        SyncSonarrSeriesCoreAsync(instanceId, seriesId, null, cancellationToken);

    public Task<SyncInstanceResult> SyncSonarrSeriesAfterDeletionAsync(string instanceId, int seriesId, Guid sourceId, CancellationToken cancellationToken) =>
        SyncSonarrSeriesCoreAsync(instanceId, seriesId, sourceId, cancellationToken);

    private async Task<SyncInstanceResult> SyncSonarrSeriesCoreAsync(string instanceId, int seriesId, Guid? deletionSourceId, CancellationToken cancellationToken)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(seriesId);

        await SyncLock.WaitAsync(cancellationToken);

        try
        {
            AppSettings settings = await settingsService.GetAsync(cancellationToken);
            ArrInstanceSettings instance = settings.SonarrInstances.FirstOrDefault(value => value.Id == instanceId)
                ?? throw new ApiProblemException(StatusCodes.Status404NotFound, "Sonarr instance not found", $"No Sonarr instance exists for id '{instanceId}'.");
            if (deletionSourceId.HasValue && deletionSourceId != instance.SnapshotSourceId)
                throw new ApiProblemException(409, "Sonarr connection changed", "The deletion belongs to a previous connection.");
            SonarrInstanceSnapshot? previous = settings.SonarrSnapshots.FirstOrDefault(instance.CanResume);
            // Establish the baseline once; subsequent targeted syncs never read unrelated series.
            if (previous is null || (await historyStore.GetLibraryHistoryEventsAsync(ArrApplicationKind.Sonarr, cancellationToken))
                .Any(e => e.InstanceId == instanceId && e.NeedsHistoryBackfill))
            {
                using var activity = activities.EnqueueSync(ArrApplicationKind.Sonarr, instanceId);
                using (await settingsService.BeginUpdateAsync(cancellationToken))
                    settings = await CurrentSettingsAsync(ArrApplicationKind.Sonarr, instance, cancellationToken);
                activity.MarkRunning();
                return await SyncSonarrAsync(instanceId, settings, cancellationToken);
            }

            DateTimeOffset observedAt = DateTimeOffset.UtcNow;
            SonarrSeriesSnapshot series = await sonarrClient.FetchSeriesSnapshotAsync(instance, seriesId, cancellationToken);
            IReadOnlyList<SonarrHistoryResource> resources = await sonarrClient.FetchSeriesHistoryAsync(instance, seriesId, cancellationToken);
            DateTimeOffset since = previous.SeriesSyncTimes.GetValueOrDefault(seriesId,
                previous.LastFullSyncAt ?? previous.SyncedAt);
            resources = resources.Where(history => history.SeriesId == seriesId && history.Date > since && history.Date <= observedAt).ToArray();
            SonarrInstanceSnapshot merged = new()
            {
                InstanceId = instance.Id,
                InstanceName = instance.Name,
                SyncedAt = observedAt,
                LastFullSyncAt = previous.LastFullSyncAt ?? previous.SyncedAt,
                SeriesSyncTimes = new(previous.SeriesSyncTimes) { [seriesId] = observedAt },
                Series = [.. previous.Series.Where(value => value.SeriesId != seriesId), series],
                PosterUrls = new(previous.PosterUrls) { [seriesId] = series.PosterRemoteUrl }
            };
            merged.Series = merged.Series.OrderBy(value => value.Title, StringComparer.OrdinalIgnoreCase).ToList();
            await PersistSonarrSnapshotAsync(instance, previous, merged, resources, cancellationToken, seriesId: seriesId);
            if (!deletionSourceId.HasValue) symlinkMatching.Request();
            logger.LogInformation("Synchronized Sonarr series {SeriesId} in instance {InstanceId}.", seriesId, instanceId);
            return new SyncInstanceResult { Message = "Sonarr series synchronized.", SyncedAt = observedAt, ItemCount = 1 };
        }
        finally { SyncLock.Release(); }
    }

    private async Task PersistSonarrSnapshotAsync(ArrInstanceSettings instance, SonarrInstanceSnapshot? previous,
        SonarrInstanceSnapshot snapshot, IReadOnlyList<SonarrHistoryResource> resources, CancellationToken token, bool backfill = false, int? seriesId = null)
    {
        // A single-series update cannot verify the other rows in a legacy snapshot.
        snapshot.SourceId = seriesId.HasValue ? previous?.SourceId : instance.SnapshotSourceId;
        Dictionary<int, SonarrSeriesSnapshot> priorSeries = previous?.SourceId is null
            ? [] : previous.Series.ToDictionary(value => value.SeriesId);
        foreach (SonarrSeriesSnapshot series in snapshot.Series)
        {
            if (!priorSeries.TryGetValue(series.SeriesId, out SonarrSeriesSnapshot? known)
                || known.TvdbId != series.TvdbId || known.TitleSlug != series.TitleSlug) continue;
            if (string.IsNullOrWhiteSpace(series.Titles.OriginalTitle)) series.Titles.OriginalTitle = known.Titles.OriginalTitle;
            foreach ((string code, MediaTitleTranslation translation) in known.Titles.Translations)
                series.Titles.Translations.TryAdd(code, translation);
        }
        IReadOnlyList<LibraryChangeHistoryEntry> historyEntries = LibraryChangeHistoryBuilder.BuildSonarrEntries(instance, snapshot, previous, resources);
        IReadOnlyList<LibraryChangeHistoryEntry> persisted = await historyStore.GetLibraryHistoryEventsAsync(ArrApplicationKind.Sonarr, token);
        List<LibraryChangeHistoryEntry> combined = LibraryHistoryReconciler.MergeEvents(persisted, historyEntries);
        combined.AddRange(LibraryHistoryReconciler.InferSonarrDeletions(instance, previous, snapshot, combined, seriesId));
        combined.AddRange(LibraryHistoryReconciler.InferSonarrAdditions(instance, previous, snapshot, combined, seriesId));
        IReadOnlyList<LibraryChangeHistoryEntry> seeds = LibraryHistorySeedBuilder.BuildSonarrSeeds(instance, snapshot, combined);
        combined = LibraryHistoryReconciler.MergeEvents(combined, seeds);
        // A targeted sync contains stale observations of other series; only a full sync can
        // establish a new measured total for the entire instance.
        if (!seriesId.HasValue)
            combined = LibraryInventoryHistoryBuilder.Observe(combined, ArrApplicationKind.Sonarr, instance.Id, instance.Name, snapshot.SyncedAt,
                snapshot.Series.SelectMany(series => series.Seasons).SelectMany(season => season.Episodes)
                    .Where(episode => episode.HasFile).Sum(episode => episode.File.Size ?? 0));
        if (backfill) LibraryHistoryReconciler.CompleteBackfill(combined, instance.Id);

        using IDisposable lease = await settingsService.BeginUpdateAsync(token);
        AppSettings current = await CurrentSettingsAsync(ArrApplicationKind.Sonarr, instance, token);
        await historyStore.AppendSnapshotHistoryAsync(ArrApplicationKind.Sonarr, snapshot.InstanceId, snapshot.InstanceName,
            snapshot.SyncedAt, snapshot, token);

        List<LibraryChangeHistoryEntry> projected = LibraryHistoryReconciler.Project(combined);
        await historyStore.ReplaceLibraryHistoryAsync(ArrApplicationKind.Sonarr, projected, token, combined);

        LibraryFilterValues filterValues = LibraryFilterValuesBuilder.Build(instance.Id, snapshot);

        current.SonarrSnapshots = [.. current.SonarrSnapshots.Where(value => value.InstanceId != instance.Id), snapshot];
        current.LibraryFilterValues = [.. current.LibraryFilterValues.Where(value => value.InstanceId != instance.Id), filterValues];
        await settingsService.SaveAsync(current, token);
    }

    // Called under the settings update lease, after the remote reads and before any history or snapshot writes.
    private async Task<AppSettings> CurrentSettingsAsync(ArrApplicationKind kind, ArrInstanceSettings source, CancellationToken token)
    {
        AppSettings current = await settingsService.GetAsync(token);
        var instances = kind == ArrApplicationKind.Sonarr ? current.SonarrInstances : current.RadarrInstances;
        if (!instances.Any(value => value.Id == source.Id && value.SnapshotSourceId == source.SnapshotSourceId
            && value.BaseUrl == source.BaseUrl && value.ApiKey == source.ApiKey))
            throw new ApiProblemException(StatusCodes.Status409Conflict, "Connection changed",
                "The instance changed during synchronization. Synchronize the current connection again.");
        return current;
    }

    private async Task<SyncInstanceResult> SyncRadarrAsync(
        string instanceId,
        AppSettings settings,
        CancellationToken cancellationToken)
    {
        ArrInstanceSettings? instance = settings.RadarrInstances.FirstOrDefault(
            (currentInstance) => currentInstance.Id == instanceId);

        if (instance is null)
        {
            logger.LogWarning("Radarr instance {InstanceId} was not found for snapshot sync.", instanceId);
            throw new ApiProblemException(
                StatusCodes.Status404NotFound,
                "Radarr instance not found",
                $"No Radarr instance exists for id '{instanceId}'.");
        }

        logger.LogInformation("Starting Radarr snapshot sync for instance {InstanceName}.", instance.Name);
        RadarrInstanceSnapshot? previousSnapshot = settings.RadarrSnapshots.FirstOrDefault(instance.CanResume);
        bool hasRadarrLibraryHistory = await historyStore.HasLibraryHistoryAsync(
            ArrApplicationKind.Radarr,
            instanceId,
            cancellationToken);
        IReadOnlyList<LibraryChangeHistoryEntry> raw = await historyStore.GetLibraryHistoryEventsAsync(ArrApplicationKind.Radarr, cancellationToken);
        bool backfill = raw.Any(e => e.InstanceId == instanceId && e.NeedsHistoryBackfill);
        RadarrInstanceSnapshot snapshot = await radarrClient.FetchSnapshotAsync(instance, cancellationToken);
        snapshot.SourceId = instance.SnapshotSourceId;
        if (previousSnapshot?.SourceId is not null) ReuseRadarrTitles(snapshot.Movies, previousSnapshot.Movies);
        DateTimeOffset historyStart = previousSnapshot?.SyncedAt ?? GetRadarrBootstrapDate(snapshot);
        if (!hasRadarrLibraryHistory || backfill)
        {
            historyStart = backfill ? DateTimeOffset.UnixEpoch : GetRadarrBootstrapDate(snapshot);
        }
        IReadOnlyList<RadarrHistoryResource> historyResources = await radarrClient.FetchHistorySinceAsync(
            instance,
            historyStart,
            cancellationToken);
        historyResources = historyResources.Where(history => history.Date <= snapshot.SyncedAt).ToArray();
        IReadOnlyList<LibraryChangeHistoryEntry> historyEntries = LibraryChangeHistoryBuilder.BuildRadarrEntries(
            instance,
            snapshot,
            previousSnapshot,
            historyResources);
        using IDisposable lease = await settingsService.BeginUpdateAsync(cancellationToken);
        AppSettings current = await CurrentSettingsAsync(ArrApplicationKind.Radarr, instance, cancellationToken);
        await historyStore.AppendSnapshotHistoryAsync(
            ArrApplicationKind.Radarr,
            snapshot.InstanceId,
            snapshot.InstanceName,
            snapshot.SyncedAt,
            snapshot,
            cancellationToken);
        IReadOnlyList<LibraryChangeHistoryEntry> persistedRadarrHistory = await historyStore.GetLibraryHistoryEventsAsync(
            ArrApplicationKind.Radarr,
            cancellationToken);
        List<LibraryChangeHistoryEntry> combinedRadarrHistory = LibraryHistoryReconciler.MergeEvents(persistedRadarrHistory, historyEntries);
        combinedRadarrHistory.AddRange(LibraryHistoryReconciler.InferRadarrDeletions(instance, previousSnapshot, snapshot, combinedRadarrHistory));
        IReadOnlyList<LibraryChangeHistoryEntry> radarrSeedEntries = LibraryHistorySeedBuilder.BuildRadarrSeeds(
            instance,
            snapshot,
            combinedRadarrHistory);
        combinedRadarrHistory = LibraryHistoryReconciler.MergeEvents(combinedRadarrHistory, radarrSeedEntries);
        combinedRadarrHistory = LibraryInventoryHistoryBuilder.Observe(combinedRadarrHistory, ArrApplicationKind.Radarr,
            instance.Id, instance.Name, snapshot.SyncedAt, snapshot.Movies.Where(movie => movie.HasFile).Sum(movie => movie.File.Size ?? 0));
        if (backfill) LibraryHistoryReconciler.CompleteBackfill(combinedRadarrHistory, instanceId);
        await historyStore.ReplaceLibraryHistoryAsync(
            ArrApplicationKind.Radarr, LibraryHistoryReconciler.Project(combinedRadarrHistory),
            cancellationToken, combinedRadarrHistory);

        LibraryFilterValues radarrFilterValues = LibraryFilterValuesBuilder.Build(instance.Id, snapshot);
        // Enrichment may have finished while the full sync was reading files/history.
        ReuseRadarrTitles(snapshot.Movies, current.RadarrSnapshots
            .Where(value => value.InstanceId == instanceId && value.SourceId == instance.SnapshotSourceId)
            .SelectMany(value => value.Movies));
        current.RadarrSnapshots = [.. current.RadarrSnapshots.Where(item => item.InstanceId != instanceId), snapshot];
        current.LibraryFilterValues = [.. current.LibraryFilterValues.Where(item => item.InstanceId != instanceId), radarrFilterValues];
        await settingsService.SaveAsync(current, cancellationToken);

        logger.LogInformation(
            "Completed Radarr snapshot sync for instance {InstanceName} with {ItemCount} items.",
            instance.Name,
            snapshot.Movies.Count);

        // A movie that arrived or changed is exactly what the specials were waiting for.
        symlinkMatching.Request();

        return new SyncInstanceResult
        {
            Message = "Radarr data synchronized.",
            SyncedAt = snapshot.SyncedAt,
            ItemCount = snapshot.Movies.Count
        };
    }

    private static void ReuseRadarrTitles(IEnumerable<RadarrMovieSnapshot> movies, IEnumerable<RadarrMovieSnapshot> previous)
    {
        Dictionary<int, RadarrMovieSnapshot> byId = previous.ToDictionary(value => value.MovieId);
        foreach (RadarrMovieSnapshot movie in movies)
        {
            if (!byId.TryGetValue(movie.MovieId, out RadarrMovieSnapshot? known) || known.TmdbId != movie.TmdbId) continue;
            if (string.IsNullOrWhiteSpace(movie.Titles.OriginalTitle)) movie.Titles.OriginalTitle = known.Titles.OriginalTitle;
            movie.Titles.Translations = known.Titles.Translations;
            if (known.Title != movie.Title)
                foreach (MediaTitleTranslation translation in movie.Titles.Translations.Values)
                    translation.RetryAt = DateTimeOffset.MinValue;
        }
    }

    private static DateTimeOffset GetSonarrBootstrapDate(SonarrInstanceSnapshot snapshot)
    {
        return snapshot.Series
            .SelectMany(series => series.Seasons)
            .SelectMany(season => season.Episodes)
            .Min(episode => episode.File.CreatedAt) ?? snapshot.SyncedAt;
    }

    private static DateTimeOffset GetRadarrBootstrapDate(RadarrInstanceSnapshot snapshot)
    {
        return snapshot.Movies.Min(movie => movie.File.CreatedAt) ?? snapshot.SyncedAt;
    }
}
