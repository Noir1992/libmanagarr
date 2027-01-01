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
        group.MapGet("/queue/count", GetQueueCountAsync);

        var actions = group.MapGroup("/queue/actions");
        actions.AddEndpointFilter(async (context, next) =>
        {
            try { return await next(context); }
            catch (QueueActionException ex) { return Results.Conflict(new { code = ex.Message }); }
            catch (Exception) when (!context.HttpContext.RequestAborted.IsCancellationRequested)
            {
                return Results.Json(new { code = "unavailable" }, statusCode: StatusCodes.Status502BadGateway);
            }
        });
        actions.MapPost("/grab", async (QueueGrab request, QueueActions service, CancellationToken token) =>
        {
            await service.GrabAsync(request, token);
            return TypedResults.NoContent();
        });
        actions.MapPost("/preview", (QueueSelection selection, QueueActions service, CancellationToken token) =>
            service.PreviewAsync(selection, token));
        actions.MapGet("/{id:guid}/episodes/{seriesId:int}", (Guid id, int seriesId, QueueActions service, CancellationToken token) =>
            service.EpisodesAsync(id, seriesId, token));
        actions.MapPost("/{id:guid}/check", (Guid id, ImportEdit[] edits, QueueActions service, CancellationToken token) =>
            service.RecheckAsync(id, edits, token));
        actions.MapPost("/{id:guid}/confirm", (Guid id, QueueConfirmation confirmation, QueueActions service, CancellationToken token) =>
            service.ConfirmAsync(id, confirmation, token));
        actions.MapGet("/{id:guid}", (Guid id, QueueActions service) => service.Status(id));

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

        foreach ((ArrApplicationKind kind, IEnumerable<ArrInstanceSettings> configured) in Configured(settings))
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

    // The navigation badge counts the rows the page would list, without carrying them to the browser.
    private static async Task<Ok<QueueCountResponse>> GetQueueCountAsync(
        ISettingsService settingsService,
        QueueSnapshotCache cache,
        CancellationToken cancellationToken)
    {
        AppSettings settings = await settingsService.GetSnapshotAsync(cancellationToken);
        int count = 0;
        List<QueueReadFailure> failedReads = [];
        int blockedCount = 0;
        bool stale = false;

        foreach ((ArrApplicationKind kind, IEnumerable<ArrInstanceSettings> configured) in Configured(settings))
        {
            foreach (ArrInstanceSettings instance in configured)
            {
                QueueInstanceState? state = cache.StateFor(kind, instance);
                count += state?.Entries.Count ?? 0;
                blockedCount += state?.Entries.Count(row => row.State is "importProblem" or "failed"
                    || string.Equals(row.Details.Status, "downloadclientunavailable", StringComparison.OrdinalIgnoreCase)) ?? 0;
                if (state is { Stale: true } or { Error: not null })
                    failedReads.Add(new(kind.ToString(), instance.Id));
                stale |= state is null || state.Stale || state.Error is not null;
            }
        }

        return TypedResults.Ok(new QueueCountResponse { Count = count, BlockedCount = blockedCount, FailedReads = failedReads, Stale = stale });
    }

    // Radarr before Sonarr, in the order the page lists its tables.
    private static (ArrApplicationKind Kind, IEnumerable<ArrInstanceSettings> Instances)[] Configured(AppSettings settings) =>
    [
        (ArrApplicationKind.Radarr, settings.RadarrInstances),
        (ArrApplicationKind.Sonarr, settings.SonarrInstances)
    ];

    // No published read yet means the first check is still running; a failure that never succeeded stays unloaded.
    private static QueueInstanceStatus Status(ArrApplicationKind kind, ArrInstanceSettings instance, QueueInstanceState? state) => new()
    {
        InstanceId = instance.Id,
        ConnectionId = state?.Connection.Id,
        Name = instance.Name,
        Application = kind,
        Loaded = state is not null && state.Error is null,
        Entries = state?.Entries ?? [],
        Stale = state?.Stale ?? false,
        Error = state?.Error,
        FetchedAt = state?.FetchedAt
    };
}
