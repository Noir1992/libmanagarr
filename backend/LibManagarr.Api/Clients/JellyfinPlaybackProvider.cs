using System.Globalization;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Clients;

public interface IPlaybackProvider
{
    string Provider { get; }
    Task<string> ReadServerIdAsync(MediaServer server, CancellationToken token);
    Task<PlaybackOptions> DiscoverAsync(MediaServer server, CancellationToken token);
    Task<PlaybackResult> ReadAsync(MediaServer server, CancellationToken token);
    Task<PlaybackResult> InspectAsync(MediaServer server, CancellationToken token);
    Task<PlaybackStatus> ReadStatusAsync(MediaServer server, string user, Guid item, CancellationToken token)
        => throw new NotSupportedException();
}

public sealed class JellyfinPlaybackProvider(HttpClient http) : IPlaybackProvider
{
    public string Provider => "jellyfin";

    private sealed record ServerInfo(string? Id);
    private sealed record Folder(string? ItemId, string Name);
    private sealed record Page(Item[] Items, int? TotalRecordCount);
    private sealed record Progress(bool Played, long PlaybackPositionTicks, DateTimeOffset? LastPlayedDate);
    private sealed record Item(string Id, string Type, Dictionary<string, string>? ProviderIds, string? SeriesId,
        int? ParentIndexNumber, int? IndexNumber, int? IndexNumberEnd, Progress? UserData, string? Name, string? SeriesName)
    {
        public int ExternalId(string name) =>
            int.TryParse(ProviderIds?.GetValueOrDefault(name), CultureInfo.InvariantCulture, out int id) ? id : 0;
    }

    private async Task<T> GetAsync<T>(MediaServer server, string path, CancellationToken token)
    {
        using HttpRequestMessage request = new(HttpMethod.Get, $"{server.BaseUrl}/{path}");
        request.Headers.Authorization = new("MediaBrowser", $"Token=\"{server.ApiKey}\"");
        using HttpResponseMessage response = await http.SendAsync(request, token);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<T>(token) ?? throw new InvalidDataException("Empty Jellyfin response.");
    }

    public async Task<string> ReadServerIdAsync(MediaServer server, CancellationToken token)
    {
        var info = await GetAsync<ServerInfo>(server, "System/Info/Public", token);
        if (string.IsNullOrWhiteSpace(info.Id)) throw new InvalidDataException("Missing Jellyfin server ID.");
        return Guid.TryParse(info.Id, out var guid) ? guid.ToString("N") : info.Id.Trim();
    }

    public async Task<PlaybackOptions> DiscoverAsync(MediaServer server, CancellationToken token)
    {
        var users = await GetAsync<PlaybackChoice[]>(server, "Users", token);
        return new(users, await DiscoverLibrariesAsync(server, token));
    }

    private async Task<PlaybackChoice[]> DiscoverLibrariesAsync(MediaServer server, CancellationToken token)
    {
        var folders = await GetAsync<Folder[]>(server, "Library/VirtualFolders", token);
        return folders.Where(f => !string.IsNullOrEmpty(f.ItemId))
            .Select(f => new PlaybackChoice(f.ItemId!, f.Name)).ToArray();
    }

    private static PlaybackStatus Status(Progress? data) => data switch
    {
        null => throw new InvalidDataException("Missing Jellyfin user data."),
        { Played: true } => PlaybackStatus.Watched,
        { PlaybackPositionTicks: > 0 } => PlaybackStatus.Started,
        _ => PlaybackStatus.Unwatched
    };

    public async Task<PlaybackStatus> ReadStatusAsync(MediaServer server, string user, Guid item, CancellationToken token)
    {
        var current = await GetAsync<Item>(server, $"Items/{item:N}?userId={Uri.EscapeDataString(user)}", token);
        if (!Guid.TryParse(current.Id, out var actual) || actual != item)
            throw new InvalidDataException("Unexpected Jellyfin item.");
        return Status(current.UserData);
    }

    public async Task<PlaybackResult> InspectAsync(MediaServer server, CancellationToken token)
    {
        var options = await DiscoverLibrariesAsync(server, token);
        if (server.LibraryIds.Except(options.Select(l => l.Id)).Any())
            throw new InvalidDataException("A selected Jellyfin library is missing.");
        Dictionary<string, PlaybackStatus> states = [];
        Dictionary<string, PlaybackIssue> issues = [];
        var result = new PlaybackResult([new(server.Id, server.Name, states, null)], issues.Values);
        foreach (string library in server.LibraryIds)
        {
            var items = await ReadItemsAsync(server, null, library, token);
            var series = items.Where(i => i.Type == "Series").ToDictionary(i => i.Id);
            result.SeriesIds.UnionWith(series.Values.Select(i => i.ExternalId("Tvdb")));
            foreach (var item in items.Where(i => i.Type != "Series"))
            {
                var parent = item.SeriesId is null ? null : series.GetValueOrDefault(item.SeriesId);
                if (MapItem(item, parent, PlaybackStatus.Unwatched, states, _ => { }) is { } reason)
                    issues[item.Id] = new("Jellyfin", DisplayTitle(item, parent), item.Id, reason);
            }
        }
        return result;
    }

    public async Task<PlaybackResult> ReadAsync(MediaServer server, CancellationToken token)
    {
        var options = await DiscoverAsync(server, token);
        if (server.LibraryIds.Except(options.Libraries.Select(l => l.Id)).Any())
            throw new InvalidDataException("A selected Jellyfin library is missing.");
        List<PlaybackUser> users = [];
        Dictionary<string, PlaybackIssue> issues = [];
        var result = new PlaybackResult(users, issues.Values);
        foreach (string id in server.UserIds)
        {
            var user = options.Users.FirstOrDefault(u => u.Id == id)
                ?? throw new InvalidDataException("A selected Jellyfin user is missing.");
            Dictionary<string, PlaybackStatus> states = [];
            foreach (string library in server.LibraryIds)
            {
                var items = await ReadItemsAsync(server, id, library, token);
                var series = items.Where(i => i.Type == "Series").ToDictionary(i => i.Id);
                foreach (var item in items.Where(i => i.Type != "Series"))
                {
                    var status = Status(item.UserData);
                    var parent = item.SeriesId is null ? null : series.GetValueOrDefault(item.SeriesId);
                    string userId = $"{server.Id}/{id}";
                    var source = (userId, Guid.TryParse(item.Id, out var guid) ? guid.ToString("N") : item.Id);
                    if (MapItem(item, parent, status, states, key =>
                    {
                        if (server.WebhookSecret != null)
                        {
                            if (!result.Keys.TryGetValue(source, out var keys)) result.Keys[source] = keys = [];
                            keys.Add(key);
                        }
                        if (item.UserData is { Played: true, LastPlayedDate: { } at } &&
                            (!result.PlayedAt.TryGetValue((userId, key), out var old) || at < old))
                            result.PlayedAt[(userId, key)] = at;
                    }) is { } reason)
                    {
                        issues[item.Id] = new("Jellyfin", DisplayTitle(item, parent), item.Id, reason);
                    }
                }
            }
            users.Add(new($"{server.Id}/{id}", $"{user.Name} · {server.Name}", states, server.SeerrUsers.GetValueOrDefault(id)));
        }
        return result;
    }

    private static string DisplayTitle(Item item, Item? series)
    {
        if (item.Type == "Movie") return item.Name ?? item.Id;
        string season = item.ParentIndexNumber?.ToString("00", CultureInfo.InvariantCulture) ?? "?";
        string episode = item.IndexNumber?.ToString("00", CultureInfo.InvariantCulture) ?? "?";
        string title = $"{series?.Name ?? item.SeriesName} S{season}E{episode}".Trim();
        return item.Name is null ? title : $"{title} · {item.Name}";
    }

    private static string? MapItem(Item item, Item? series, PlaybackStatus status, Dictionary<string, PlaybackStatus> states, Action<string> mapped)
    {
        void Record(PlaybackItem media)
        {
            string key = media.Key;
            mapped(key);
            if (!states.TryGetValue(key, out var existing) || status > existing) states[key] = status;
        }

        if (item.Type == "Movie")
        {
            int movie = item.ExternalId("Tmdb");
            if (movie <= 0) return "missingTmdb";
            Record(new(movie));
            return null;
        }
        if (series is null) return "missingSeries";
        int tvdb = series.ExternalId("Tvdb");
        if (tvdb <= 0) return "missingTvdb";
        if (item.ParentIndexNumber is not int season || item.IndexNumber is not int first) return "missingNumber";
        long last = item.IndexNumberEnd ?? first;
        if (last < first || last - first > 1000) return "invalidRange";
        for (long number = first; number <= last; number++)
            Record(new(tvdb, season, (int)number));
        return null;
    }

    private async Task<List<Item>> ReadItemsAsync(MediaServer server, string? user, string folder, CancellationToken token)
    {
        string owner = user is null ? "" : $"UserId={Uri.EscapeDataString(user)}&";
        string userData = user is null ? "false" : "true";
        List<Item> items = [];
        int? expected = null;
        do
        {
            var page = await GetAsync<Page>(server,
                $"Items?{owner}ParentId={Uri.EscapeDataString(folder)}" +
                "&Recursive=true&IncludeItemTypes=Movie,Series,Episode&CollapseBoxSetItems=false" +
                $"&Fields=ProviderIds&EnableUserData={userData}" +
                $"&EnableImages=false&SortBy=SortName&Limit=500&StartIndex={items.Count}", token);
            expected ??= page.TotalRecordCount ?? throw new InvalidDataException("Missing Jellyfin item count.");
            if (page.TotalRecordCount != expected || page.Items.Length == 0 && items.Count < expected)
                throw new InvalidDataException("Incomplete Jellyfin page.");
            items.AddRange(page.Items);
        } while (items.Count < expected);
        if (items.Count != expected || items.Select(i => i.Id).Distinct().Count() != expected)
            throw new InvalidDataException("Inconsistent Jellyfin item count.");
        return items;
    }
}
