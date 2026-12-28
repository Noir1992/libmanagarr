namespace LibManagarr.Api.Models;

public sealed record PlaybackChoice(string Id, string Name);
public sealed record PlaybackOptions(PlaybackChoice[] Users, PlaybackChoice[] Libraries);
public sealed record SeerrAccountChoice(string Id, string Name, string? JellyfinUserId);
public sealed record MediaServer(string Id, string Name, string BaseUrl, string ApiKey,
    string[] LibraryIds, string[] UserIds, Dictionary<string, string> SeerrUsers, string Provider = "jellyfin",
    string? WebhookSecret = null, string? CallbackBaseUrl = null);

public sealed record PlaybackHistoryStatus(bool Connected, bool HasHistory, DateTimeOffset? LastObserved);
public sealed record PlaybackServerIdentity(string Provider, string RemoteId, string ServerId);

public enum PlaybackStatus { Unwatched, Started, Watched }

public sealed record PlaybackUser(string Id, string Name, Dictionary<string, PlaybackStatus> Items, string? SeerrId);
public sealed record PlaybackIssue(string Source, string Title, string Reference, string Reason);
public sealed record PlaybackResult(List<PlaybackUser> Users, IReadOnlyCollection<PlaybackIssue> Issues)
{
    public Dictionary<(string User, string Key), DateTimeOffset> PlayedAt { get; } = [];
    public Dictionary<(string User, string Item), HashSet<string>> Keys { get; } = [];
    public HashSet<int> SeriesIds { get; } = [];
}
public sealed record WatchCount(int Watched, int Total);
public sealed record WatchTotals(WatchCount Movies, WatchCount Episodes);
public sealed record UserWatchTotals(string Id, string Name, WatchTotals Library, WatchTotals? Requests);
public sealed record WatchPoint(DateTimeOffset OccurredAt, WatchTotals Library, UserWatchTotals[] Users, int Unmatched, bool Estimated = false);

public readonly record struct PlaybackItem(int ProviderId, int? Season = null, int? Episode = null)
{
    public string Key => Season is null ? $"m:{ProviderId}" : $"e:{ProviderId}:{Season}:{Episode}";

    public static IEnumerable<PlaybackItem> Episodes(SonarrSeriesSnapshot series) =>
        from season in series.Seasons
        from episode in season.Episodes
        where episode.HasFile
        select new PlaybackItem(series.TvdbId ?? 0, season.SeasonNumber, episode.EpisodeNumber);
}
