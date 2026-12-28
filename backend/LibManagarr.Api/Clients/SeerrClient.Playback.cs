using LibManagarr.Api.Models;

namespace LibManagarr.Api.Clients;

public sealed partial class SeerrClient
{
    private sealed record Page<T>(SeerrPageInfoResource PageInfo, List<T> Results);

    private async Task<List<T>> ReadAllAsync<T>(SeerrInstanceSettings instance, string resource, CancellationToken token)
    {
        List<T> rows = [];
        int? total = null;
        do
        {
            var page = await GetAsync<Page<T>>(instance, $"/api/v1/{resource}?take=100&skip={rows.Count}", token);
            int count = page?.PageInfo?.TotalResults ?? throw new InvalidDataException("Missing Seerr page count.");
            total ??= count;
            if (total != count || page.Results.Count == 0 && rows.Count < total)
                throw new InvalidDataException("Incomplete Seerr data.");
            rows.AddRange(page.Results);
        } while (rows.Count < total);
        if (rows.Count != total) throw new InvalidDataException("Inconsistent Seerr page count.");
        return rows;
    }

    public Task<List<SeerrUserResource>> PlaybackUsersAsync(SeerrInstanceSettings instance, CancellationToken token) =>
        ReadAllAsync<SeerrUserResource>(instance, "user", token);

    public async Task<Dictionary<string, HashSet<string>>> PlaybackRequestsAsync(SeerrInstanceSettings instance,
        IEnumerable<PlaybackItem> inventory, CancellationToken token,
        Dictionary<(string User, string Key), DateTimeOffset>? requestedAt = null)
    {
        var seasons = inventory.Where(i => i.Season.HasValue).ToLookup(i => (i.ProviderId, i.Season));
        var requests = await ReadAllAsync<SeerrRequestResource>(instance, "request", token);
        Dictionary<int, int?> tvdbIds = [];
        Dictionary<string, HashSet<string>> result = [];
        foreach (var request in requests)
        {
            if (request.RequestedBy?.Id is not string user || request.Media is not { } media ||
                request.Status?.ToLowerInvariant() is not ("2" or "4" or "5" or "approved" or "processing" or "available")) continue;
            if (!result.TryGetValue(user, out var keys)) result[user] = keys = [];
            void Include(string key)
            {
                keys.Add(key);
                if (requestedAt != null && DateTimeOffset.TryParse(request.CreatedAt, System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.AssumeUniversal, out var date)
                    && (!requestedAt.TryGetValue((user, key), out var old) || date < old)) requestedAt[(user, key)] = date;
            }
            int tmdb = int.TryParse(media.TmdbId, out var parsed) ? parsed : 0;
            string? type = media.MediaType ?? request.MediaType;
            if (type == "movie" && tmdb > 0) Include(new PlaybackItem(tmdb).Key);
            if (type != "tv") continue;
            int? tvdb = media.TvdbId;
            if (tvdb is not > 0 && tmdb > 0 && !tvdbIds.TryGetValue(tmdb, out tvdb))
            {
                tvdb = (await GetMediaMetadataAsync(instance, "tv", tmdb, token))?.ExternalIds?.TvdbId;
                tvdbIds[tmdb] = tvdb;
            }
            if (tvdb is not > 0) continue;
            foreach (int? season in (request.Seasons ?? []).Select(s => s.SeasonNumber).OfType<int>())
                foreach (var episode in seasons[(tvdb.Value, season)]) Include(episode.Key);
        }
        return result;
    }
}
