using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using LibManagarr.Api.Models.Auth;

namespace LibManagarr.Api.Services;

/// <summary>
/// Validates the antiforgery token of every mutating /api request before the endpoint runs,
/// including the anonymous Setup/Login/Logout/Password calls. ARR, Jellyfin and Seerr receive endpoints use
/// alternative shared-secret authentication. A missing or invalid CSRF token on other routes
/// answers with a plain 400 problem and never reaches the handler.
/// </summary>
public sealed class ApiAntiforgeryMiddleware(RequestDelegate next, IAntiforgery antiforgery)
{
    private static readonly HashSet<string> UnsafeHttpMethods = new(StringComparer.OrdinalIgnoreCase) { "POST", "PUT", "PATCH", "DELETE" };

    public async Task InvokeAsync(HttpContext context)
    {
        if (UnsafeHttpMethods.Contains(context.Request.Method) &&
            context.Request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase) &&
            context.GetEndpoint()?.Metadata.GetMetadata<ArrWebhookAuthenticationMetadata>() is null &&
            context.GetEndpoint()?.Metadata.GetMetadata<Endpoints.JellyfinWebhookAuthenticationMetadata>() is null &&
            context.GetEndpoint()?.Metadata.GetMetadata<SeerrWebhookAuthenticationMetadata>() is null)
        {
            bool isValid = await antiforgery.IsRequestValidAsync(context);
            if (!isValid)
            {
                ProblemDetails problem = new() { Title = "The request verification token is missing or invalid.", Status = StatusCodes.Status400BadRequest };
                problem.Extensions["code"] = AuthErrorCodes.InvalidCsrfToken;
                await TypedResults.Problem(problem).ExecuteAsync(context);
                return;
            }
        }

        await next(context);
    }
}
