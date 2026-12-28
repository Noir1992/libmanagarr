using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class PlaybackService(PlaybackStore store, IEnumerable<IPlaybackProvider> providers, ISettingsService settings,
    SeerrClient seerr, TimeProvider clock, ILogger<PlaybackService> log, IHistoryStore? libraryHistory = null, SymlinkChangeHub? changes = null) : IScheduledTaskHandler
{
    public string TaskKey => "watchDataSync";

    public async Task ExecuteAsync(CancellationToken cancellationToken)
    {
        await store.Sync.WaitAsync(cancellationToken);
        try { await RefreshAsync(cancellationToken); }
        finally { store.Sync.Release(); }
    }

    public async Task ReceiveAsync(PlaybackNotice notice, CancellationToken token)
    {
        await store.Sync.WaitAsync(token);
        try
        {
            var servers = store.Servers;
            var server = servers.FirstOrDefault(s => s.Id == notice.ServerId);
            if (server == null || !server.UserIds.Contains(notice.UserId)
                || !ArrWebhookCredentials.Matches(server.WebhookSecret, notice.Secret)) return;
            var index = store.Index;
            if (index == null || index.Servers != servers)
            {
                await RefreshAsync(token);
                return;
            }
            string id = $"{server.Id}/{notice.UserId}";
            if (!index.Keys.TryGetValue((id, notice.Item.ToString("N")), out var keys)) return;
            var user = store.Users.Single(u => u.Id == id);
            var provider = providers.Single(p => p.Provider == server.Provider);
            var status = await provider.ReadStatusAsync(server, notice.UserId, notice.Item, token);
            if (keys.All(key => user.Items[key] == status)) return;
            // Another version of this item can still have a higher playback state.
            if (index.Keys.Any(pair => pair.Key.User == id && pair.Value != keys && pair.Value.Overlaps(keys)))
            {
                await RefreshAsync(token);
                return;
            }
            var items = new Dictionary<string, PlaybackStatus>(user.Items);
            foreach (var key in keys) items[key] = status;
            var users = store.Users.Select(u => u.Id == id ? u with { Items = items } : u).ToArray();
            var point = Measure(clock.GetUtcNow(), index.Inventory, users.ToList(), index.Requests, index.Unmatched);
            await store.SaveAsync(servers, servers, users, point, token);
            changes?.Publish("library", "watch");
        }
        finally { store.Sync.Release(); }
    }

    private async Task CheckIdentityAsync(IPlaybackProvider provider, MediaServer server,
        List<PlaybackServerIdentity> remember, CancellationToken token)
    {
        var remote = await provider.ReadServerIdAsync(server, token);
        var known = store.Identities.FirstOrDefault(i => i.ServerId == server.Id);
        if (known != null)
        {
            if (known.RemoteId != remote)
                throw new InvalidDataException("Jellyfin server ID changed. Create a new connection for the replacement server.");
            return;
        }
        var owner = store.Identities.Concat(remember).FirstOrDefault(i => i.Provider == server.Provider && i.RemoteId == remote);
        if (owner == null) remember.Add(new(server.Provider, remote, server.Id));
        else log.LogWarning("Duplicate Jellyfin connection {Id}. Keeping history mapped to {Owner}.", server.Id, owner.ServerId);
    }

    private async Task RefreshAsync(CancellationToken cancellationToken)
    {
        var servers = store.Servers;
        if (servers.Length == 0)
        {
            log.LogInformation("Skipping watch sync because no media server is configured.");
            return;
        }
        var config = await settings.GetSnapshotAsync(cancellationToken);
        var files = Files(config).Select(file => file.Item).ToArray();
        var inventory = files.Where(item => item.ProviderId > 0).ToHashSet();
        List<PlaybackUser> users = [];
        Dictionary<(string User, string Key), DateTimeOffset> played = [], requested = [];
        Dictionary<(string User, string Item), HashSet<string>> keys = [];
        List<PlaybackServerIdentity> remember = [];
        int unmatched = files.Count(item => item.ProviderId <= 0);
        foreach (var server in servers)
        {
            var provider = providers.Single(p => p.Provider == server.Provider);
            await CheckIdentityAsync(provider, server, remember, cancellationToken);
            var result = await provider.ReadAsync(server, cancellationToken);
            users.AddRange(result.Users);
            foreach (var entry in result.Keys) keys[entry.Key] = entry.Value;
            if (store.NeedsSeed)
                foreach (var entry in result.PlayedAt) played[entry.Key] = entry.Value;
            unmatched += result.Issues.Count;
        }

        Dictionary<string, HashSet<string>>? requests = null;
        bool failed = false;
        if (config.Seerr is { } instance)
        {
            try
            {
                var accounts = await seerr.PlaybackUsersAsync(instance, cancellationToken);
                users = users.Select(user => ResolveAccount(user, accounts)).ToList();
                requests = await seerr.PlaybackRequestsAsync(instance, inventory, cancellationToken, store.NeedsSeed ? requested : null);
            }
            catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
            {
                log.LogWarning(ex, "Skipping Seerr watch figures.");
                failed = true;
            }
        }

        if (users.Count == 0 || !inventory.Any(item => users.Any(user => user.Items.ContainsKey(item.Key))))
            throw new InvalidDataException("No Jellyfin items match the available Arr library. Previous watch data retained.");

        var point = Measure(clock.GetUtcNow(), inventory, users, requests, unmatched);
        WatchSeed? seed = null;
        if (store.NeedsSeed)
        {
            var entries = libraryHistory == null ? [] : await libraryHistory.GetLibraryHistoryAsync(null, cancellationToken);
            seed = new(config, entries, users, played, requests == null ? [] : requested, store.SeedBefore ?? point.OccurredAt);
        }
        await store.SaveAsync(servers, servers, users.ToArray(), point, cancellationToken, seed, remember);
        store.Index = new(servers, inventory, requests, unmatched, keys);
        changes?.Publish("library", "watch");
        if (failed) throw new InvalidDataException("Library watch data saved. Seerr request sync failed.");
    }

    private static IEnumerable<(PlaybackItem Item, string Instance, string Title, int Id)> Files(AppSettings settings)
    {
        foreach (var snapshot in settings.RadarrSnapshots)
            foreach (var movie in snapshot.Movies.Where(m => m.HasFile))
                yield return (new(movie.TmdbId ?? 0), snapshot.InstanceName, movie.Title, movie.MovieId);

        foreach (var snapshot in settings.SonarrSnapshots)
            foreach (var series in snapshot.Series)
                foreach (var episode in PlaybackItem.Episodes(series))
                    yield return (episode, snapshot.InstanceName, series.Title, series.SeriesId);
    }

    public static IEnumerable<PlaybackIssue> Diagnose(AppSettings config, PlaybackResult result)
    {
        foreach (var issue in result.Issues) yield return issue;

        var available = result.Users.SelectMany(user => user.Items.Keys).ToHashSet();
        HashSet<PlaybackItem> checkedItems = [];
        foreach (var (item, instance, title, id) in Files(config))
        {
            bool episode = item.Season.HasValue;
            string source = episode ? "Sonarr" : "Radarr";
            string reason = episode ? "missingTvdb" : "missingTmdb";
            string reference = $"#{id}";
            bool wholeSeries = false;
            if (item.ProviderId > 0)
            {
                if (available.Contains(item.Key)) continue;
                wholeSeries = episode && !result.SeriesIds.Contains(item.ProviderId);
                if (!checkedItems.Add(wholeSeries ? new(item.ProviderId, -1) : item)) continue;
                reason = episode ? "episodeNotFound" : "notFound";
                if (wholeSeries) reason = "seriesNotFound";
                reference = $"{(episode ? "TVDB" : "TMDB")} {item.ProviderId}";
            }
            if (!string.IsNullOrWhiteSpace(instance)) source += $" · {instance}";
            string name = string.IsNullOrWhiteSpace(title) ? $"{source} #{id}" : title;
            if (episode && !wholeSeries) name += $" S{item.Season:00}E{item.Episode:00}";
            yield return new(source, name, reference, reason);
        }
    }

    public static PlaybackUser ResolveAccount(PlaybackUser user, List<SeerrUserResource> accounts)
    {
        string? id = user.SeerrId;
        if (string.IsNullOrEmpty(id))
        {
            string local = user.Id.Split('/')[^1];
            var matches = accounts.Where(a => string.Equals(a.JellyfinUserId, local, StringComparison.OrdinalIgnoreCase) ||
                Guid.TryParse(local, out var key) && Guid.TryParse(a.JellyfinUserId, out var other) && key == other).ToArray();
            id = matches.Length == 1 ? matches[0].Id : null;
        }
        return user with { SeerrId = accounts.Any(a => a.Id == id) ? id : null };
    }

    public static WatchPoint Measure(DateTimeOffset now, HashSet<PlaybackItem> inventory, List<PlaybackUser> users,
        Dictionary<string, HashSet<string>>? requests, int unmatched)
    {
        HashSet<string> all = [];
        List<UserWatchTotals> totals = [];
        foreach (var user in users)
        {
            var available = inventory.Where(i => user.Items.ContainsKey(i.Key)).ToArray();
            all.UnionWith(available.Select(i => i.Key));
            bool Seen(string key) => user.Items[key] == PlaybackStatus.Watched;
            WatchTotals? requested = null;
            if (requests is not null && user.SeerrId is { } id)
            {
                var own = requests.GetValueOrDefault(id);
                requested = Count(available.Where(i => own?.Contains(i.Key) == true), Seen);
            }
            totals.Add(new(user.Id, user.Name, Count(available, Seen), requested));
        }
        var library = Count(inventory.Where(item => all.Contains(item.Key)),
            key => users.Any(u => u.Items.GetValueOrDefault(key) == PlaybackStatus.Watched));
        return new(now, library, totals.ToArray(), unmatched + inventory.Count - all.Count);
    }

    private static WatchTotals Count(IEnumerable<PlaybackItem> items, Func<string, bool> seen)
    {
        int films = 0, episodes = 0, watchedFilms = 0, watchedEpisodes = 0;
        foreach (var item in items)
        {
            if (item.Season.HasValue)
            {
                episodes++;
                if (seen(item.Key)) watchedEpisodes++;
            }
            else
            {
                films++;
                if (seen(item.Key)) watchedFilms++;
            }
        }
        return new(new(watchedFilms, films), new(watchedEpisodes, episodes));
    }
}
