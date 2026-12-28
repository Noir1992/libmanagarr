using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Endpoints;

public static class PlaybackEndpoints
{
    public static ValueTask<object?> IncludeUsers(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        if (context.Arguments[0] is PlaybackQuery query)
            query.PlaybackUsers = context.HttpContext.RequestServices.GetRequiredService<PlaybackStore>().Users;
        return next(context);
    }

    public static void MapPlaybackEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/playback").RequireAuthorization();
        group.MapGet("/servers", (PlaybackStore store) => store.Servers.Select(s => s with { ApiKey = "", WebhookSecret = null }));
        group.MapPost("/test", TestAsync);
        group.MapGet("/servers/{id}/diagnostics", DiagnoseAsync);
        group.MapPut("/servers", SaveAsync);
        group.MapDelete("/servers/{id}", DeleteAsync);
        group.MapGet("/status", (PlaybackStore store) => store.Status);
        group.MapDelete("/history", ClearHistoryAsync);
        group.MapGet("/timeline", (PlaybackStore store, DateTimeOffset? start, DateTimeOffset? end, CancellationToken token)
            => store.TimelineAsync(start, end, token));
        group.MapGet("/history", (PlaybackStore store, DateTimeOffset? start, DateTimeOffset? end, CancellationToken token)
            => store.HistoryAsync(start, end, token));
        group.MapGet("/accounts", async (ISettingsService settings, SeerrClient seerr, CancellationToken token) =>
        {
            if ((await settings.GetSnapshotAsync(token)).Seerr is not { } config) return Results.Ok(Array.Empty<SeerrAccountChoice>());
            var accounts = await seerr.PlaybackUsersAsync(config, token);
            return Results.Ok(accounts.Where(a => a.Id != null)
                .Select(a => new SeerrAccountChoice(a.Id!, a.DisplayName ?? a.Username ?? a.Id!, a.JellyfinUserId)));
        });
    }

    private static MediaServer? Prepare(MediaServer server, MediaServer[] servers)
    {
        string url = server.BaseUrl?.Trim().TrimEnd('/') ?? "";
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
            || uri.UserInfo.Length + uri.Query.Length + uri.Fragment.Length > 0 || server.Provider != "jellyfin") return null;
        var previous = servers.FirstOrDefault(s => s.Id == server.Id);
        if (!string.IsNullOrEmpty(server.Id) && previous is null) return null;
        // Never forward a stored key to a changed address.
        string? key = server.ApiKey?.Trim();
        if (string.IsNullOrEmpty(key) && previous?.BaseUrl == url) key = previous.ApiKey;
        if (string.IsNullOrEmpty(key) || key.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('-' or '_'))) return null;
        return server with { Id = previous?.Id ?? Guid.NewGuid().ToString("N"), BaseUrl = url, ApiKey = key,
            WebhookSecret = previous?.WebhookSecret, CallbackBaseUrl = previous?.CallbackBaseUrl };
    }

    private static async Task<IResult> DiagnoseAsync(string id, PlaybackStore store, ISettingsService settings,
        IEnumerable<IPlaybackProvider> providers, CancellationToken token)
    {
        var server = store.Servers.FirstOrDefault(s => s.Id == id);
        if (server is null) return Results.NotFound();
        var config = await settings.GetSnapshotAsync(token);
        try
        {
            var result = await providers.Single(p => p.Provider == server.Provider).InspectAsync(server, token);
            return Results.Ok(PlaybackService.Diagnose(config, result).OrderBy(issue => issue.Title).ToArray());
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or InvalidDataException or System.Text.Json.JsonException)
        {
            return Results.StatusCode(StatusCodes.Status502BadGateway);
        }
    }

    private static async Task<IResult> TestAsync(MediaServer server, PlaybackStore store,
        IEnumerable<IPlaybackProvider> providers, CancellationToken token)
    {
        if (Prepare(server, store.Servers) is not { } connection) return Results.BadRequest();
        try
        {
            return Results.Ok(await providers.Single(p => p.Provider == connection.Provider).DiscoverAsync(connection, token));
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or InvalidDataException or System.Text.Json.JsonException)
        {
            return Results.StatusCode(StatusCodes.Status502BadGateway);
        }
    }

    private static IResult Conflict(string code) => Results.Conflict(new { code });

    private static async Task<string?> IdentifyAsync(IPlaybackProvider provider, MediaServer server, CancellationToken token)
    {
        try { return await provider.ReadServerIdAsync(server, token); }
        catch (Exception ex) when (!token.IsCancellationRequested &&
            ex is HttpRequestException or OperationCanceledException or InvalidDataException or System.Text.Json.JsonException)
        {
            return null;
        }
    }

    private static async Task<(string? Remote, IResult? Error)> ProbeAsync(MediaServer connection, MediaServer? previous,
        MediaServer[] servers, IReadOnlyList<PlaybackServerIdentity> identities, IEnumerable<IPlaybackProvider> providers,
        CancellationToken token)
    {
        if (previous?.BaseUrl == connection.BaseUrl) return (null, null);
        if (connection.WebhookSecret != null) return (null, Conflict("webhookActive"));
        var provider = providers.Single(p => p.Provider == connection.Provider);
        var original = identities.FirstOrDefault(i => i.ServerId == connection.Id)?.RemoteId;
        if (previous != null && original == null)
            original = await IdentifyAsync(provider, previous, token);
        var remote = await IdentifyAsync(provider, connection, token);
        if (string.IsNullOrWhiteSpace(remote)) return (null, Results.StatusCode(StatusCodes.Status502BadGateway));
        if (original != null && original != remote) return (null, Conflict("differentServer"));

        // Cover existing installations before their first sync has recorded all IDs.
        if (previous == null)
        {
            var unknown = servers.Where(s => s.Provider == connection.Provider && !identities.Any(i => i.ServerId == s.Id));
            foreach (var active in unknown)
                if (await IdentifyAsync(provider, active, token) == remote) return (null, Conflict("alreadyConnected"));
        }
        return (remote, null);
    }

    // Recheck under the sync lock. A concurrent sync may have recorded the ID during the HTTP calls.
    private static (PlaybackServerIdentity? Identity, IResult? Error) ResolveIdentity(MediaServer connection,
        string? remote, bool creating, PlaybackStore store)
    {
        if (remote == null) return (null, null);
        var known = store.Identities.FirstOrDefault(i => i.ServerId == connection.Id);
        if (known != null && known.RemoteId != remote) return (null, Conflict("differentServer"));
        var owner = store.Identities.FirstOrDefault(i => i.Provider == connection.Provider && i.RemoteId == remote);
        if (owner == null) return (new(connection.Provider, remote, connection.Id), null);
        if (owner.ServerId == connection.Id || (creating && !store.Servers.Any(s => s.Id == owner.ServerId)))
            return (owner, null);
        return (null, Conflict("alreadyConnected"));
    }

    private static async Task<IResult> SaveAsync(MediaServer server, PlaybackStore store, IEnumerable<IPlaybackProvider> providers,
        SymlinkChangeHub changes, CancellationToken token)
    {
        var before = store.Servers;
        if (Prepare(server, before) is not { } connection || string.IsNullOrWhiteSpace(server.Name)
            || server.UserIds is not { Length: > 0 } || server.LibraryIds is not { Length: > 0 }
            || server.SeerrUsers is null || server.UserIds.Concat(server.LibraryIds).Any(string.IsNullOrWhiteSpace))
            return Results.BadRequest();
        var previous = before.FirstOrDefault(s => s.Id == connection.Id);
        var (remote, error) = await ProbeAsync(connection, previous, before, store.Identities, providers, token);
        if (error != null) return error;

        await store.Sync.WaitAsync(token);
        try
        {
            if (store.Servers != before) return Conflict("changed");
            var (identity, conflict) = ResolveIdentity(connection, remote, previous == null, store);
            if (conflict != null) return conflict;
            if (identity != null) connection = connection with { Id = identity.ServerId };
            connection = connection with { Name = server.Name.Trim(), UserIds = server.UserIds.Distinct().ToArray(),
                LibraryIds = server.LibraryIds.Distinct().ToArray() };
            var updated = previous == null ? [..before, connection] : before.Select(s => s.Id == connection.Id ? connection : s).ToArray();
            var retained = previous?.BaseUrl == connection.BaseUrl && connection.LibraryIds.ToHashSet().SetEquals(previous.LibraryIds)
                ? connection.UserIds.Select(user => $"{connection.Id}/{user}").ToHashSet() : [];
            var users = store.Users.Where(u => !u.Id.StartsWith(connection.Id + "/", StringComparison.Ordinal) || retained.Contains(u.Id)).ToArray();
            await store.SaveAsync(before, updated, users, null, token,
                remember: identity != null && !store.Identities.Contains(identity) ? [identity] : null);
            changes.Publish("library", "watch");
            return Results.Ok(connection with { ApiKey = "", WebhookSecret = null });
        }
        finally { store.Sync.Release(); }
    }

    private static Task<IResult> ClearHistoryAsync(PlaybackStore store, SymlinkChangeHub changes, CancellationToken token)
        => RemoveAsync(null, false, true, store, changes, token);

    private static Task<IResult> DeleteAsync(string id, bool? localOnly, bool? deleteHistory,
        PlaybackStore store, SymlinkChangeHub changes, CancellationToken token)
        => RemoveAsync(id, localOnly == true, deleteHistory == true, store, changes, token);

    private static async Task<IResult> RemoveAsync(string? id, bool localOnly, bool deleteHistory,
        PlaybackStore store, SymlinkChangeHub changes, CancellationToken token)
    {
        var before = store.Servers;
        await store.Sync.WaitAsync(token);
        try
        {
            if (store.Servers != before) return Conflict("changed");
            if (id != null)
            {
                var server = before.FirstOrDefault(s => s.Id == id);
                if (server == null) return Results.NotFound();
                if (!localOnly && server.WebhookSecret != null) return Conflict("webhookActive");
            }
            var updated = before.Where(s => s.Id != id).ToArray();
            if (deleteHistory && updated.Length != 0) return Conflict("connected");
            var users = updated.Length == 0 ? [] : store.Users.Where(u => !u.Id.StartsWith(id + "/", StringComparison.Ordinal)).ToArray();
            await store.SaveAsync(before, updated, users, null, token, deleteHistory: deleteHistory);
            changes.Publish("library", "watch");
            return Results.NoContent();
        }
        finally { store.Sync.Release(); }
    }
}
