using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace LibManagarr.Api.Endpoints;

public static class ArrWebhookEndpoints
{
    public static IEndpointRouteBuilder MapArrWebhookEndpoints(this IEndpointRouteBuilder endpoints)
    {
        RouteGroupBuilder group = endpoints.MapGroup("/api/settings/{kind}/{instanceId}/webhook").RequireAuthorization();
        group.AddEndpointFilter(async (context, next) =>
        {
            try { return await next(context); }
            catch (ApiProblemException error) { return Results.Problem(statusCode: error.StatusCode, title: error.Title, detail: error.Detail); }
        });
        group.MapGet("", (string kind, string instanceId, string? callbackBaseUrl, string? applicationOrigin, ArrWebhookService service, CancellationToken token) =>
            service.GetAsync(ParseKind(kind), instanceId, callbackBaseUrl, token, applicationOrigin));
        group.MapPost("", (string kind, string instanceId, ConfigureArrWebhookRequest request,
            [FromHeader(Name = WebhookTarget.RevisionHeader)] Guid? revision, IConfiguration configuration, ArrWebhookService service, CancellationToken token) =>
        {
            string? callback = WebhookTarget.DeploymentBaseUrl(configuration);
            return service.ConfigureAsync(ParseKind(kind), instanceId, callback is null ? request : request with { CallbackBaseUrl = callback }, token, revision);
        });
        group.MapDelete("", async (string kind, string instanceId,
            [FromHeader(Name = WebhookTarget.RevisionHeader)] Guid? revision, ArrWebhookService service, CancellationToken token) =>
        {
            await service.DeleteAsync(ParseKind(kind), instanceId, token, revision);
            return Results.NoContent();
        });
        return endpoints;
    }

    private static ArrApplicationKind ParseKind(string value) =>
        Enum.TryParse(value, true, out ArrApplicationKind kind) && kind is ArrApplicationKind.Sonarr or ArrApplicationKind.Radarr
            ? kind : throw new ApiProblemException(400, "Invalid ARR kind", "Only Sonarr and Radarr support these webhooks.");
}
