using LibManagarr.Api.Models;
using System.Text.Json;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Endpoints;

public sealed class JellyfinWebhookAuthenticationMetadata
{
    public static JellyfinWebhookAuthenticationMetadata Instance { get; } = new();
    private JellyfinWebhookAuthenticationMetadata() { }
}

public static class JellyfinWebhookEndpoints
{
    public static void MapJellyfinWebhooks(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/playback/servers/{id}/webhook").RequireAuthorization();
        group.AddEndpointFilter(async (context, next) =>
        {
            try { return await next(context); }
            catch (ApiProblemException error) { return Results.Problem(statusCode: error.StatusCode, title: error.Title); }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or InvalidDataException)
            { return Results.StatusCode(502); }
        });
        group.MapGet("", (string id, JellyfinWebhookService service, CancellationToken token) => service.GetAsync(id, token));
        group.MapPut("", (string id, JellyfinHookRequest input, JellyfinWebhookService service, CancellationToken token)
            => service.UpdateAsync(id, input, token));
        group.MapDelete("", (string id, JellyfinWebhookService service, CancellationToken token)
            => service.UpdateAsync(id, null, token));
        endpoints.MapPost("/api/playback/events/{id}", ReceiveAsync).AllowAnonymous()
            .WithMetadata(JellyfinWebhookAuthenticationMetadata.Instance).RequireRateLimiting("arr-event");
    }

    private sealed record Message(string? Event, string? User, string? Item);

    private static async Task<IResult> ReceiveAsync(string id, HttpRequest request, PlaybackStore store,
        PlaybackNotifications notifications, CancellationToken token)
    {
        var server = store.Servers.FirstOrDefault(s => s.Id == id);
        var header = request.Headers[ArrWebhookCredentials.HeaderName];
        if (server == null || header.Count != 1 || !ArrWebhookCredentials.Matches(server.WebhookSecret, header[0]))
            return Results.NotFound();
        const int limit = 4096;
        if (request.ContentLength > limit) return Results.StatusCode(413);
        var body = new byte[limit + 1];
        int length = await request.Body.ReadAtLeastAsync(body, body.Length, throwOnEndOfStream: false, cancellationToken: token);
        if (length > limit) return Results.StatusCode(413);
        try
        {
            var message = JsonSerializer.Deserialize<Message>(body.AsSpan(0, length), JsonSerializerOptions.Web);
            if (message?.Event is not ("PlaybackStart" or "PlaybackStop" or "UserDataSaved")
                || !Guid.TryParse(message.User, out var user) || !Guid.TryParse(message.Item, out var item)) return Results.BadRequest();
            string? userId = server.UserIds.FirstOrDefault(value => Guid.TryParse(value, out var allowed) && allowed == user);
            if (userId == null) return Results.Accepted();
            return notifications.Enqueue(new(server.Id, userId, item, server.WebhookSecret!))
                ? Results.Accepted() : Results.StatusCode(503);
        }
        catch (JsonException) { return Results.BadRequest(); }
    }
}
