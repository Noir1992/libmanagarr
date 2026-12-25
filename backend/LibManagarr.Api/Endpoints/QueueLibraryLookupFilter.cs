using System.Text.Json;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Endpoints;

/// <summary>Read a queued title directly when the saved library cannot supply a verified row.</summary>
internal sealed class QueueLibraryLookupFilter(ArrApplicationKind kind) : IEndpointFilter
{
    internal static IResult SyncRequired() => TypedResults.Conflict(new { code = "librarySyncRequired" });

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        if (context.Arguments[0] is not LibraryRequestFilter { ConnectionId: Guid connectionId, MediaId: > 0 } filter)
            return await next(context);

        var services = context.HttpContext.RequestServices;
        var token = context.HttpContext.RequestAborted;
        var settings = await services.GetRequiredService<ISettingsService>().GetSnapshotAsync(token);
        var instance = LiveLookupInstance(settings, filter);
        if (instance is null) return await next(context);

        int mediaId = filter.MediaId.Value;
        if (!services.GetRequiredService<QueueSnapshotCache>().MatchesConnection(kind, instance, connectionId, mediaId))
            return TypedResults.Conflict();

        try
        {
            filter.LiveSnapshot = await ReadTitleAsync(services, instance, mediaId, token);
            services.GetRequiredService<LibraryPosterService>().Remember(connectionId, mediaId, filter.LiveSnapshot);
        }
        catch (Exception error) when (!token.IsCancellationRequested && error is HttpRequestException or JsonException or OperationCanceledException)
        {
            return SyncRequired();
        }
        // ArrDownloadStatusFilter validates the connection again after the network round trip.
        return await next(context);
    }

    private ArrInstanceSettings? LiveLookupInstance(AppSettings settings, LibraryRequestFilter filter)
    {
        bool series = kind == ArrApplicationKind.Sonarr;
        var ids = series ? filter.SonarrInstanceFilter : filter.RadarrInstanceFilter;
        if (ids.Count != 1) return null;
        var instances = series ? settings.SonarrInstances : settings.RadarrInstances;
        var instance = instances.Find(candidate => candidate.Id == ids[0]);
        if (instance is null) return null;
        IInstanceSnapshot? snapshot = series
            ? settings.SonarrSnapshots.Find(item => item.InstanceId == instance.Id)
            : settings.RadarrSnapshots.Find(item => item.InstanceId == instance.Id);
        if (snapshot is null) return instance;
        if (!instance.CanResume(snapshot)) return null;
        if (snapshot.SourceId is null) return instance;

        bool present = snapshot switch
        {
            SonarrInstanceSnapshot sonarr => sonarr.Series.Any(row => row.SeriesId == filter.MediaId),
            RadarrInstanceSnapshot radarr => radarr.Movies.Any(row => row.MovieId == filter.MediaId),
            _ => true
        };
        return present ? null : instance;
    }

    private async Task<IInstanceSnapshot> ReadTitleAsync(IServiceProvider services, ArrInstanceSettings instance, int id, CancellationToken token)
    {
        if (kind == ArrApplicationKind.Sonarr)
        {
            var series = await services.GetRequiredService<SonarrClient>().FetchSeriesSnapshotAsync(instance, id, token);
            return new SonarrInstanceSnapshot
            {
                InstanceId = instance.Id, InstanceName = instance.Name, SourceId = instance.SnapshotSourceId,
                SyncedAt = DateTimeOffset.UtcNow, Series = [series], PosterUrls = new() { [id] = series.PosterRemoteUrl }
            };
        }

        var movie = await services.GetRequiredService<RadarrClient>().FetchMovieSnapshotAsync(instance, id, token);
        movie.SourceId = instance.SnapshotSourceId;
        return movie;
    }
}
