using Microsoft.AspNetCore.Http.HttpResults;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Endpoints;

// Every configured instance's activity queue, answered from the snapshot the background check publishes.
public static class QueueEndpoints
{
    public static IEndpointRouteBuilder MapQueueEndpoints(this IEndpointRouteBuilder endpoints)
    {
        RouteGroupBuilder group = endpoints.MapGroup("/api");
        group.RequireAuthorization();

        group.MapGet("/queue", GetQueueAsync);

        return endpoints;
    }

    // Only the published state is read here: opening the page must not add a request to any instance,
    // whose api key stays in the backend together with the raw ARR answers.
    private static async Task<Ok<QueueResponse>> GetQueueAsync(
        ISettingsService settingsService,
        QueueSnapshotCache cache,
        TimeProvider clock,
        CancellationToken cancellationToken)
    {
        AppSettings settings = await settingsService.GetSnapshotAsync(cancellationToken);
        List<QueueInstanceStatus> instances = [];

        foreach ((ArrApplicationKind kind, IEnumerable<ArrInstanceSettings> configured) in new (ArrApplicationKind, IEnumerable<ArrInstanceSettings>)[]
        {
            (ArrApplicationKind.Radarr, settings.RadarrInstances),
            (ArrApplicationKind.Sonarr, settings.SonarrInstances)
        })
        {
            foreach (ArrInstanceSettings instance in configured)
                instances.Add(Status(kind, instance, cache.StateFor(kind, instance)));
        }

        return TypedResults.Ok(new QueueResponse
        {
            FetchedAt = clock.GetUtcNow().ToUniversalTime(),
            Instances = instances
        });
    }

    // No published read yet means the first check is still running; a failure that never succeeded stays unloaded.
    private static QueueInstanceStatus Status(ArrApplicationKind kind, ArrInstanceSettings instance, QueueInstanceState? state) => new()
    {
        InstanceId = instance.Id,
        Name = instance.Name,
        Application = kind,
        Loaded = state is not null && state.Error is null,
        Entries = state?.Entries ?? [],
        Stale = state?.Stale ?? false,
        Error = state?.Error,
        FetchedAt = state?.FetchedAt
    };
}
