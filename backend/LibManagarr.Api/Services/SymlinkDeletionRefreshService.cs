using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

/// <summary>Refreshes confirmed deletions without holding the link operation gate during Sonarr reads.</summary>
public sealed class SymlinkDeletionRefreshService(
    ISymlinkStore store, ISnapshotSyncService snapshots, SymlinkSuggestionService matching, ISettingsService settings,
    ILogger<SymlinkDeletionRefreshService> logger)
{
    public async Task<bool> RunAsync(CancellationToken token)
    {
        var pending = await store.GetDeletionRefreshesAsync(token);
        bool retry = false;
        foreach (var series in pending.GroupBy(r => (r.Pair.SonarrInstanceId, r.Pair.SonarrSeriesId, r.Link?.DeletionSourceId)))
        {
            try
            {
                var instance = (await settings.GetSnapshotAsync(token)).SonarrInstances.Find(value => value.Id == series.Key.SonarrInstanceId);
                if (instance is not null && instance.CanResumeSource(series.Key.DeletionSourceId))
                {
                    await snapshots.SyncSonarrSeriesAfterDeletionAsync(instance.Id, series.Key.SonarrSeriesId, instance.SnapshotSourceId, token);
                    foreach (var episode in series.DistinctBy(r => r.Pair.SonarrEpisodeId))
                        await matching.RefreshDeletedEpisodeAsync(episode.Pair, token, instance.SnapshotSourceId);
                }
                else if (logger.IsEnabled(LogLevel.Information))
                {
                    logger.LogInformation("Discarding superseded deletion refresh for Sonarr instance {InstanceId}, series {SeriesId}.",
                        series.Key.SonarrInstanceId, series.Key.SonarrSeriesId);
                }
                foreach (SymlinkDeletionRefresh completed in series)
                {
                    await store.RemoveDeletionRefreshAsync(completed.LinkId, token);
                }
            }
            catch (OperationCanceledException) when (token.IsCancellationRequested) { throw; }
            catch (Exception exception)
            {
                retry = true;
                logger.LogWarning(exception, "Refreshing deleted links in Sonarr series {SeriesId} is pending.", series.Key.SonarrSeriesId);
            }
        }
        return retry;
    }
}
