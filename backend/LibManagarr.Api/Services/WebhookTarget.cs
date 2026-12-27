using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public static class WebhookTarget
{
    public const string RevisionHeader = "X-Connection-Revision";

    // Older clients omit the revision. The editor sends the one returned by the connection save.
    public static void CheckRevision(Guid? expected, Guid current)
    {
        if (expected.HasValue && expected.Value != current)
            throw new ApiProblemException(409, "Connection changed", "The connection has changed. Close the editor and reload the instance.");
    }

    public static bool SameServer(string? previous, string? next) =>
        previous is not null && previous.TrimEnd('/') == next?.Trim().TrimEnd('/');

    public static string? DeploymentBaseUrl(IConfiguration configuration)
    {
        string? value = configuration["Webhooks:CallbackBaseUrl"]?.Trim();
        if (string.IsNullOrEmpty(value)) return null;
        if (!Uri.TryCreate(value, UriKind.Absolute, out Uri? uri) || uri.Scheme is not ("http" or "https")
            || uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0)
            throw new ApiProblemException(500, "Invalid webhook configuration", "Set Webhooks__CallbackBaseUrl to an absolute HTTP(S) base URL.");
        return uri.AbsoluteUri.TrimEnd('/');
    }
}
