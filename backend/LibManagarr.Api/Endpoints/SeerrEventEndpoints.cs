using System.Text.Json;
using LibManagarr.Api.Services;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Endpoints;

public static class SeerrEventEndpoints
{
    public const int MaximumBodyBytes = 4096;
    private static readonly HashSet<string> Events = ["MEDIA_PENDING", "MEDIA_APPROVED", "MEDIA_AVAILABLE", "MEDIA_FAILED",
        "MEDIA_DECLINED", "MEDIA_AUTO_APPROVED", "MEDIA_AUTO_REQUESTED"];

    public static IEndpointRouteBuilder MapSeerrEventEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/seerr/events", ReceiveAsync).AllowAnonymous()
            .WithMetadata(SeerrWebhookAuthenticationMetadata.Instance).RequireRateLimiting("arr-event");
        RouteGroupBuilder group = endpoints.MapGroup("/api/settings/seerr/webhook").RequireAuthorization();
        group.AddEndpointFilter(async (context, next) =>
        {
            try { return await next(context); }
            catch (ApiProblemException error) { return Results.Problem(statusCode: error.StatusCode, title: error.Title, detail: error.Detail); }
            catch (HttpRequestException) { return Results.Problem(statusCode: 502, title: "Seerr webhook settings could not be updated."); }
        });
        group.MapGet("", (SeerrWebhookService service, CancellationToken token) => service.GetAsync(token));
        group.MapPut("", (ConfigureSeerrWebhookRequest request, SeerrWebhookService service, CancellationToken token) =>
            service.ConfigureAsync(request.CallbackUrl, token));
        group.MapDelete("", async (SeerrWebhookService service, CancellationToken token) =>
        {
            await service.DeleteAsync(token);
            return Results.NoContent();
        });
        return endpoints;
    }

    private static void HandleVerification(JsonElement payload, string type, string id, ArrWebhookOperations operations)
    {
        if (type == "TEST_NOTIFICATION" && payload.TryGetProperty("verification", out var challenge)
            && challenge.ValueKind == JsonValueKind.String)
            operations.Confirm(ArrApplicationKind.Seerr, id, challenge.GetString());
    }

    private static async Task<IResult> ReceiveAsync(HttpRequest request, ISettingsService settings,
        RequestUpdateSignals signals, ArrWebhookOperations operations, PlaybackStore playback, ScheduledTaskService tasks, CancellationToken token)
    {
        var instance = (await settings.GetSnapshotAsync(token)).Seerr;
        string? supplied = request.Headers.Authorization.Count == 1 ? request.Headers.Authorization[0] : null;
        if (!ArrWebhookCredentials.Matches(instance?.WebhookSecret, supplied)) return Results.NotFound();
        if (request.ContentLength > MaximumBodyBytes) return Results.StatusCode(413);
        byte[] body = new byte[MaximumBodyBytes + 1];
        int length = 0;
        while (length < body.Length)
        {
            int read = await request.Body.ReadAsync(body.AsMemory(length), token);
            if (read == 0) break;
            length += read;
        }
        if (length > MaximumBodyBytes) return Results.StatusCode(413);
        try
        {
            using JsonDocument payload = JsonDocument.Parse(body.AsMemory(0, length), new() { MaxDepth = 8 });
            if (payload.RootElement.ValueKind == JsonValueKind.Object
                && payload.RootElement.TryGetProperty("notification_type", out JsonElement type)
                && type.ValueKind == JsonValueKind.String)
            {
                if (Events.Contains(type.GetString()!))
                {
                    signals.Request();
                    if (playback.Servers.Length > 0) await tasks.MarkDueNowAsync("watchDataSync", token);
                }
                else HandleVerification(payload.RootElement, type.GetString()!, instance!.Id, operations);
            }
        }
        catch (JsonException) { /* Small invalid and test messages are acknowledged without a refresh. */ }
        return Results.Accepted();
    }
}
