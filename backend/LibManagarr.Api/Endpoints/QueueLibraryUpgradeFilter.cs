using System.Text.Json;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Endpoints;

/// <summary>Serve queue links during upgrades without trusting old rows or waiting for a full library sync.</summary>
internal sealed class QueueLibraryUpgradeFilter(ArrApplicationKind kind) : IEndpointFilter
{
    internal static IResult SyncRequired() => TypedResults.Conflict(new { code = "librarySyncRequired" });

    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        if (context.Arguments[0] is not LibraryRequestFilter { ConnectionId: Guid connectionId, MediaId: > 0 } filter)
            return await next(context);

        var services = context.HttpContext.RequestServices;
        var token = context.HttpContext.RequestAborted;
        var settings = await services.GetRequiredService<ISettingsService>().GetSnapshotAsync(token);
        var instance = LegacyInstance(settings, filter);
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

    private ArrInstanceSettings? LegacyInstance(AppSettings settings, LibraryRequestFilter filter)
    {
        bool series = kind == ArrApplicationKind.Sonarr;
        var ids = series ? filter.SonarrInstanceFilter : filter.RadarrInstanceFilter;
        if (ids.Count != 1) return null;
        var instances = series ? settings.SonarrInstances : settings.RadarrInstances;
        var instance = instances.Find(candidate => candidate.Id == ids[0]);
        if (instance is not { CanResumeLegacySnapshot: true }) return null;
        IInstanceSnapshot? snapshot = series
            ? settings.SonarrSnapshots.Find(item => item.InstanceId == instance.Id)
            : settings.RadarrSnapshots.Find(item => item.InstanceId == instance.Id);
        return snapshot is { SourceId: null } ? instance : null;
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
