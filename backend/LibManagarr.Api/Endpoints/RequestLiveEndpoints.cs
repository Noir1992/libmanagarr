using System.Text.Json;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Endpoints;

public static class RequestLiveEndpoints
{
    public static IEndpointRouteBuilder MapRequestLiveEndpoints(this IEndpointRouteBuilder endpoints)
    {
        RouteGroupBuilder group = endpoints.MapGroup("/api/requests").RequireAuthorization();
        group.MapGet("/count", (bool? refresh, RequestCountService counts, CancellationToken token) => counts.GetAsync(refresh == true, token));
        group.MapGet("/events", StreamAsync);
        return endpoints;
    }

    private static async Task StreamAsync(HttpContext context, RequestCountService counts, IHostApplicationLifetime lifetime)
    {
        using CancellationTokenSource stop = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted, lifetime.ApplicationStopping);
        CancellationToken token = stop.Token;
        using RequestCountService.Subscription subscription = counts.Subscribe();
        context.Response.ContentType = "text/event-stream";
        context.Response.Headers.CacheControl = "no-cache, no-transform";
        context.Response.Headers["X-Accel-Buffering"] = "no";
        context.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpResponseBodyFeature>()?.DisableBuffering();
        using PeriodicTimer timer = new(TimeSpan.FromSeconds(20));
        try
        {
            // The browser reconciles only after this message: subscription is now installed.
            await context.Response.WriteAsync("event: ready\ndata: {}\n\n", token);
            await context.Response.Body.FlushAsync(token);
            Task<RequestCountSnapshot> next = subscription.Reader.ReadAsync(token).AsTask();
            Task tick = WaitForTickAsync(timer, token);
            while (!token.IsCancellationRequested)
            {
                if (await Task.WhenAny(next, tick) == next)
                {
                    var value = await next;
                    await context.Response.WriteAsync($"data: {JsonSerializer.Serialize(value, new JsonSerializerOptions(JsonSerializerDefaults.Web))}\n\n", token);
                    next = subscription.Reader.ReadAsync(token).AsTask();
                }
                else
                {
                    await tick;
                    await context.Response.WriteAsync(": keepalive\n\n", token);
                    tick = WaitForTickAsync(timer, token);
                }
                await context.Response.Body.FlushAsync(token);
            }
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { /* Request or host stopped. */ }
        catch (IOException) { /* Client disconnected. */ }
    }

    private static async Task WaitForTickAsync(PeriodicTimer timer, CancellationToken token) =>
        _ = await timer.WaitForNextTickAsync(token);
}
