using System.Text.Json;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Endpoints;

public static class ArrEventEndpoints
{
    public const int MaximumBodyBytes = 256 * 1024;

    public static IEndpointRouteBuilder MapArrEventEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/integrations/arr-events/{instanceId}", ReceiveAsync)
            .AllowAnonymous()
            .WithMetadata(ArrWebhookAuthenticationMetadata.Instance)
            .RequireRateLimiting("arr-event");
        return endpoints;
    }

    private static async Task<IResult> ReceiveAsync(string instanceId, HttpRequest request,
        ISettingsService settingsService, ArrEvents events, ArrWebhookOperations verification, ArrDownloadService downloads,
        QueueUpdateSignals queue, ILoggerFactory loggerFactory, CancellationToken cancellationToken)
    {
        AppSettings settings = await settingsService.GetSnapshotAsync(cancellationToken);
        string? token = request.Headers[ArrWebhookCredentials.HeaderName].Count == 1
            ? request.Headers[ArrWebhookCredentials.HeaderName][0] : null;
        var matches = settings.SonarrInstances.Select(instance => (Kind: ArrApplicationKind.Sonarr, Instance: instance))
            .Concat(settings.RadarrInstances.Select(instance => (Kind: ArrApplicationKind.Radarr, Instance: instance)))
            .Where(value => value.Instance.Id == instanceId && ArrWebhookCredentials.Matches(value.Instance.WebhookToken, token))
            .ToArray();
        if (matches.Length != 1)
        {
            loggerFactory.CreateLogger("ArrEvents").LogDebug("Ignored unauthenticated ARR event.");
            return Results.NoContent();
        }

        if (request.ContentLength > MaximumBodyBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
        if (!request.HasJsonContentType()) return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);

        byte[] body = new byte[MaximumBodyBytes + 1];
        int length = 0;
        while (length < body.Length)
        {
            int read = await request.Body.ReadAsync(body.AsMemory(length), cancellationToken);
            if (read == 0) break;
            length += read;
        }
        if (length > MaximumBodyBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);

        try
        {
            using JsonDocument payload = JsonDocument.Parse(body.AsMemory(0, length), new() { MaxDepth = 32 });
            if (payload.RootElement.ValueKind != JsonValueKind.Object
                || !payload.RootElement.TryGetProperty("eventType", out JsonElement eventType)
                || eventType.ValueKind != JsonValueKind.String)
                return Results.BadRequest();

            if (eventType.GetString() == "Test" && request.Headers[ArrWebhookOperations.VerificationHeader].Count == 1)
                verification.Confirm(matches[0].Kind, instanceId, request.Headers[ArrWebhookOperations.VerificationHeader][0]);
            if (RequestsSync(matches[0].Kind, eventType.GetString()))
            {
                await downloads.ObserveAsync(matches[0].Kind, instanceId, payload.RootElement, cancellationToken);
                events.Request(matches[0].Kind, instanceId);
                if (eventType.GetString() is "Grab" or "Download" or "ManualInteractionRequired"
                    or "MovieDelete" or "SeriesDelete" or "MovieFileDelete" or "EpisodeFileDelete")
                    queue.Request(matches[0].Kind, instanceId);
            }
            return Results.NoContent();
        }
        catch (JsonException) { return Results.BadRequest(); }
    }

    private static bool RequestsSync(ArrApplicationKind kind, string? eventType) => eventType switch
    {
        "Grab" or "Download" or "Rename" or "ManualInteractionRequired" or "ApplicationUpdate" => true,
        "SeriesAdd" or "SeriesDelete" or "EpisodeFileDelete" => kind == ArrApplicationKind.Sonarr,
        "MovieAdded" or "MovieDelete" or "MovieFileDelete" => kind == ArrApplicationKind.Radarr,
        _ => false
    };
}
