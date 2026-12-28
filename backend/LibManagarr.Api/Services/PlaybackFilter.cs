using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class PlaybackFilter(LibraryRequestFilter filter)
{
    private readonly PlaybackUser[] selected = filter.PlaybackUsers
        .Where(user => filter.WatchedBy is not { Count: > 0 } || filter.WatchedBy.Contains(user.Id)).ToArray();
    private readonly bool enabled = filter.WatchedBy is { Count: > 0 } || filter.Watched is "watched" or "started" or "unwatched";

    public bool Matches(RadarrMovieSnapshot movie) => !enabled ||
        movie.HasFile && Matches([new PlaybackItem(movie.TmdbId ?? 0)], selected, filter.Watched);

    public bool Matches(SonarrSeriesSnapshot series) => !enabled ||
        Matches(PlaybackItem.Episodes(series), selected, filter.Watched);

    public static bool Matches(IEnumerable<PlaybackItem> items, PlaybackUser[] users, string? status)
    {
        int total = 0, watched = 0, started = 0, unknown = 0;
        foreach (string key in items.Select(item => item.Key))
        {
            total++;
            PlaybackStatus? best = null;
            foreach (var user in users)
                if (user.Items.TryGetValue(key, out var value) && (best is null || value > best)) best = value;
            switch (best)
            {
                case PlaybackStatus.Watched: watched++; break;
                case PlaybackStatus.Started: started++; break;
                case null: unknown++; break;
            }
        }
        return total > 0 && status switch
        {
            "watched" => total == watched,
            "started" => started > 0 || watched > 0 && watched + unknown < total,
            "unwatched" => watched + started + unknown == 0,
            _ => watched > 0
        };
    }
}
