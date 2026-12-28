using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

// A best-effort reconstruction for currently identifiable files only. LastPlayedDate
// may refer to a repeat viewing, so estimates never replace measured history.
public sealed class WatchSeed
{
    private sealed record Step(PlaybackUser User, PlaybackItem Item, bool Watched, bool Request);
    private readonly SortedDictionary<DateTimeOffset, List<Step>> steps = [];

    internal WatchSeed(AppSettings settings, IReadOnlyList<LibraryChangeHistoryEntry> history,
        IEnumerable<PlaybackUser> users, Dictionary<(string User, string Key), DateTimeOffset> played,
        Dictionary<(string User, string Key), DateTimeOffset> requested, DateTimeOffset now)
    {
        Dictionary<string, DateTimeOffset> dates = [];
        foreach (var e in history.OrderBy(e => e.OccurredAt))
        {
            if (e.ChangeType == LibraryChangeType.Added) dates[e.MediaKey] = e.OccurredAt;
            if (e.ChangeType == LibraryChangeType.Deleted) dates.Remove(e.MediaKey);
        }
        Dictionary<PlaybackItem, DateTimeOffset> files = [];
        void File(PlaybackItem item, string key, DateTimeOffset? created)
        {
            if (item.ProviderId <= 0) return;
            var at = dates.TryGetValue(key, out var date) ? date : created ?? now;
            if (!files.TryGetValue(item, out var old) || at < old) files[item] = at;
        }
        foreach (var instance in settings.RadarrSnapshots)
            foreach (var movie in instance.Movies.Where(m => m.HasFile))
                File(new(movie.TmdbId ?? 0), LibraryChangeHistoryBuilder.BuildRadarrMediaKey(instance.InstanceId, movie.MovieId),
                    movie.File.CreatedAt ?? movie.AddedAt);
        foreach (var instance in settings.SonarrSnapshots)
            foreach (var series in instance.Series)
                foreach (var season in series.Seasons)
                    foreach (var episode in season.Episodes.Where(e => e.HasFile))
                        File(new(series.TvdbId ?? 0, season.SeasonNumber, episode.EpisodeNumber),
                            LibraryChangeHistoryBuilder.BuildSonarrMediaKey(instance.InstanceId, episode.EpisodeId), episode.File.CreatedAt);

        foreach (var user in users)
        {
            foreach (var (item, available) in files)
            {
                string key = item.Key;
                if (!user.Items.TryGetValue(key, out var status)) continue;
                bool seen = status == PlaybackStatus.Watched && played.ContainsKey((user.Id, key));
                var watchedAt = seen ? played[(user.Id, key)] : now;
                var start = available < watchedAt ? available : watchedAt;
                Add(start, new(user, item, false, false), now);
                if (seen) Add(watchedAt, new(user, item, true, false), now);
                if (user.SeerrId is not string id || !requested.TryGetValue((id, key), out var requestedAt)) continue;
                var eligible = start > requestedAt ? start : requestedAt;
                Add(eligible, new(user, item, false, true), now);
                if (seen) Add(eligible > watchedAt ? eligible : watchedAt, new(user, item, true, true), now);
            }
        }
    }

    private void Add(DateTimeOffset at, Step step, DateTimeOffset now)
    {
        if (at >= now || at == default) return;
        if (!steps.TryGetValue(at, out var batch)) steps[at] = batch = [];
        batch.Add(step);
    }

    private static WatchTotals Increment(WatchTotals counts, Step step)
    {
        WatchCount Plus(WatchCount value) => step.Watched
            ? value with { Watched = value.Watched + 1 } : value with { Total = value.Total + 1 };
        return step.Item.Season.HasValue ? counts with { Episodes = Plus(counts.Episodes) } : counts with { Movies = Plus(counts.Movies) };
    }

    internal WatchPoint? Write(WatchHistory history, CancellationToken token)
    {
        WatchTotals zero = new(new(0, 0), new(0, 0));
        Dictionary<string, UserWatchTotals> users = [];
        HashSet<(PlaybackItem, bool)> counted = [];
        WatchPoint? previous = null;
        var library = zero;
        foreach (var (date, batch) in steps)
        {
            token.ThrowIfCancellationRequested();
            HashSet<string> changed = [];
            List<ItemChange> items = [];
            var before = library;
            foreach (var step in batch)
            {
                string id = step.User.Id;
                var user = users.GetValueOrDefault(id) ?? new(id, step.User.Name, zero, null);
                if (step.Request)
                    user = user with { Requests = Increment(user.Requests ?? zero, step) };
                else
                {
                    if (counted.Add((step.Item, step.Watched))) library = Increment(library, step);
                    user = user with { Library = Increment(user.Library, step) };
                    if (step.Watched) items.Add(new(id, step.Item.Key, null, PlaybackStatus.Watched));
                }
                users[id] = user;
                changed.Add(id);
            }
            if (previous != null) history.Checkpoint(previous, date);
            history.Insert(new(date, before == library ? null : library, changed.Select(id => users[id]).ToArray(),
                [], previous == null ? 0 : null, true), items);
            previous = new(date, library, users.Values.ToArray(), 0, true);
        }
        return previous;
    }
}
