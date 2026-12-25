using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.AspNetCore.Http.HttpResults;

namespace LibManagarr.Api.Endpoints;

/// <summary>Enrich both library routes from the same observation projection, without querying ARR.</summary>
public sealed class ArrDownloadStatusFilter(ArrApplicationKind kind) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        object? result = await next(context);
        while (result is INestedHttpResult nested) result = nested.Result;
        ArrDownloadService downloads = context.HttpContext.RequestServices.GetRequiredService<ArrDownloadService>();
        ISettingsService settingsService = context.HttpContext.RequestServices.GetRequiredService<ISettingsService>();
        CancellationToken token = context.HttpContext.RequestAborted;
        AppSettings settings = await settingsService.GetSnapshotAsync(token);
        if (result is Ok<SonarrLibraryBatchResponse> sonarr)
        {
            foreach (SonarrLibraryInstanceResult instance in sonarr.Value!.Instances)
            {
                if (LinkError(instance.InstanceId, instance.SnapshotSourceId) is { } error) return error;
                await SetSeriesAsync(instance.InstanceId, instance.Rows);
            }
        }
        else if (result is Ok<RadarrLibraryBatchResponse> radarr)
        {
            foreach (RadarrLibraryInstanceResult instance in radarr.Value!.Instances)
            {
                if (LinkError(instance.InstanceId, instance.SnapshotSourceId) is { } error) return error;
                await SetMoviesAsync(instance.InstanceId, instance.Rows);
            }
        }
        else if (context.HttpContext.Request.RouteValues["instanceId"] is string id)
        {
            if (result is Ok<SonarrLibraryResponse> series) await SetSeriesAsync(id, series.Value!.Rows);
            if (result is Ok<RadarrLibraryResponse> movies) await SetMoviesAsync(id, movies.Value!.Rows);
        }
        return result;

        IResult? LinkError(string id, Guid? sourceId)
        {
            if (context.Arguments[0] is not LibraryRequestFilter { ConnectionId: Guid expected }) return null;
            var instances = kind == ArrApplicationKind.Sonarr ? settings.SonarrInstances : settings.RadarrInstances;
            var instance = instances.Find(candidate => candidate.Id == id);
            if (instance is null || !context.HttpContext.RequestServices.GetRequiredService<QueueSnapshotCache>()
                .MatchesConnection(kind, instance, expected)) return TypedResults.Conflict();
            return instance.SnapshotSourceId == sourceId ? null : QueueLibraryUpgradeFilter.SyncRequired();
        }

        async Task SetSeriesAsync(string id, IReadOnlyList<SonarrLibraryEntryResponse> rows)
        {
            var status = await downloads.GetAsync(kind, id, settings, token);
            var episodes = await downloads.GetEpisodesAsync(id, settings, token);
            foreach (SonarrLibraryEntryResponse row in rows)
            {
                row.DownloadActivity = CurrentActivity(status.GetValueOrDefault(row.SeriesId));
                foreach (SonarrEpisodeResponse episode in row.Seasons.SelectMany(season => season.Episodes))
                    episode.DownloadActivity = CurrentActivity(episodes.GetValueOrDefault((row.SeriesId, episode.EpisodeId)));
            }
        }
        async Task SetMoviesAsync(string id, IReadOnlyList<RadarrLibraryEntryResponse> rows)
        {
            var status = await downloads.GetAsync(kind, id, settings, token);
            foreach (RadarrLibraryEntryResponse row in rows) row.DownloadActivity = CurrentActivity(status.GetValueOrDefault(row.MovieId));
        }
    }

    // Completion remains in the observation store for deduplication and upgrade correlation.
    // Only ongoing activity overrides availability or adds an icon in the library UI.
    private static DownloadActivity? CurrentActivity(DownloadActivity? activity) =>
        activity?.State is "queued" or "loading" or "manualIntervention" or "stale"
            or "importPending" or "importing" or "importBlocked" ? activity : null;

}
