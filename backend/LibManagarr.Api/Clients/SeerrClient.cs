using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.Caching.Memory;

namespace LibManagarr.Api.Clients;

public sealed partial class SeerrClient(HttpClient httpClient, IMemoryCache? cache = null)
{
    public async Task<int> GetPendingCountAsync(SeerrInstanceSettings instance, CancellationToken token)
    {
        JsonElement result = await GetAsync<JsonElement>(instance, "/api/v1/request/count", token);
        if (result.ValueKind != JsonValueKind.Object || !result.TryGetProperty("pending", out JsonElement pending)
            || pending.ValueKind != JsonValueKind.Number || !pending.TryGetInt32(out int count) || count < 0)
            throw new JsonException("Invalid Seerr request count.");
        return count;
    }

    public async Task<System.Text.Json.Nodes.JsonObject> GetWebhookAsync(SeerrInstanceSettings instance, CancellationToken token)
    {
        var result = await GetAsync<System.Text.Json.Nodes.JsonObject>(instance, "/api/v1/settings/notifications/webhook", token)
            ?? throw new JsonException("Invalid Seerr webhook settings.");
        // 3.0.1 can return an object here; expose the same editable JSON string on both versions.
        if (result["options"]?["jsonPayload"] is System.Text.Json.Nodes.JsonObject payload)
            result["options"]!["jsonPayload"] = payload.ToJsonString();
        return result;
    }

    public Task SaveWebhookAsync(SeerrInstanceSettings instance, System.Text.Json.Nodes.JsonObject configuration, CancellationToken token) =>
        PostWebhookAsync(instance, configuration, "/api/v1/settings/notifications/webhook", token);

    public Task TestWebhookAsync(SeerrInstanceSettings instance, System.Text.Json.Nodes.JsonObject configuration, CancellationToken token) =>
        PostWebhookAsync(instance, configuration, "/api/v1/settings/notifications/webhook/test", token);

    private async Task PostWebhookAsync(SeerrInstanceSettings instance, System.Text.Json.Nodes.JsonObject configuration, string path, CancellationToken token)
    {
        JsonElement status = await GetAsync<JsonElement>(instance, "/api/v1/status", token);
        var body = (System.Text.Json.Nodes.JsonObject)configuration.DeepClone();
        // The pinned E2E release predates Seerr's fix to stringify before storing its payload.
        // Both contracts receive a JSON string; base64 remains entirely Seerr's responsibility.
        if (status.TryGetProperty("version", out JsonElement version) && version.GetString()?.TrimStart('v') == "3.0.1")
            body["options"]!["jsonPayload"] = JsonSerializer.Serialize(body["options"]!["jsonPayload"]!.GetValue<string>());
        await SendAsync(HttpMethod.Post, instance, path, body, token);
    }

    // Seerr returns the head of the result set. Bound both deep paging and local sorting.
    public const int MaxRequestWindow = 1000;

    // Reserve half of the eight shared lookup slots for visible pages. A large title
    // sort cannot queue ahead of them, but both groups reuse successful cache entries.
    private static readonly SemaphoreSlim[] PageMetadataSlots = CreateMetadataSlots();
    private static readonly SemaphoreSlim[] TitleMetadataSlots = CreateMetadataSlots();

    private static SemaphoreSlim[] CreateMetadataSlots() =>
        [.. Enumerable.Range(0, 4).Select(_ => new SemaphoreSlim(1, 1))];

    // Overseerr sends the request status as a numeric enum; the plan's names map by position.
    private static readonly IReadOnlyDictionary<string, string> StatusByWireValue = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        ["1"] = "pending",
        ["2"] = "approved",
        ["3"] = "declined",
        ["4"] = "processing",
        ["5"] = "available",
        ["6"] = "failed",
    };

    private static readonly IReadOnlySet<string> StatusNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "pending",
        "approved",
        "declined",
        "processing",
        "available",
        "failed",
    };

    public async Task TestConnectionAsync(
        SeerrInstanceSettings instance,
        CancellationToken cancellationToken)
    {
        _ = await GetAsync<JsonElement>(instance, "/api/v1/auth/me", cancellationToken);
    }

    public async Task<SeerrRequestsResponse> GetRequestsAsync(
        SeerrInstanceSettings instance,
        int page,
        int limit,
        string sortField,
        string sortOrder,
        string? statusFilter,
        CancellationToken cancellationToken,
        TitleSortingSettings? titleSorting = null,
        RequestFilters? filters = null)
    {
        bool byTitle = sortField.Equals("title", StringComparison.OrdinalIgnoreCase);
        bool byRequester = sortField.Equals("requestedBy", StringComparison.OrdinalIgnoreCase);
        bool byModified = sortField.Equals("updatedAt", StringComparison.OrdinalIgnoreCase);
        bool filtering = filters?.HasCriteria() == true;
        bool searching = !string.IsNullOrWhiteSpace(filters?.Search);
        bool fullWindow = byTitle || byRequester || byModified || filtering || filters?.IncludeRequesters == true;
        // Text sorts need a stable candidate set. Date sorts start at the requested end
        // of the Seerr result set, including when there are more than MaxRequestWindow rows.
        int take = fullWindow ? MaxRequestWindow : page * limit;
        string direction = byTitle || byRequester ? "desc" : sortOrder.ToLowerInvariant();
        List<string> queryParts =
        [
            $"take={take}",
            byModified ? "sort=modified" : "sort=added",
            $"sortDirection={Uri.EscapeDataString(direction)}",
        ];
        if (!string.IsNullOrWhiteSpace(statusFilter))
        {
            queryParts.Add($"filter={Uri.EscapeDataString(statusFilter.ToLowerInvariant())}");
        }

        SeerrRequestsResource? resource = await GetAsync<SeerrRequestsResource>(
            instance,
            $"/api/v1/request?{string.Join('&', queryParts)}",
            cancellationToken);

        List<SeerrRequestResource> rows = resource?.Results ?? [];
        int offset = (page - 1) * limit;
        bool descending = sortOrder.Equals("desc", StringComparison.OrdinalIgnoreCase);
        IEnumerable<SeerrRequestResource> ordered = rows;
        if (byRequester)
        {
            ordered = SortByText(rows, row => row.RequestedBy?.DisplayName, descending);
        }
        else if (byModified)
        {
            // Seerr also sorts unchanged requests by their creation timestamp. Sort the
            // displayed nullable date instead, with null first ascending and last descending.
            ordered = descending
                ? rows.OrderByDescending(row => RequestDates(row).ModifiedAt)
                : rows.OrderBy(row => RequestDates(row).ModifiedAt);
        }

        string[] requesters = filters?.IncludeRequesters == true
            ? [.. rows.Select(row => row.RequestedBy?.DisplayName).OfType<string>()
                .Where(name => !string.IsNullOrWhiteSpace(name)).Distinct().Order(StringComparer.OrdinalIgnoreCase)]
            : [];
        var candidates = ordered.Select(row => (Resource: row, Request: MapRequest(row)))
            .Where(item => !filtering || filters!.Matches(item.Request)).ToList();
        bool resolveAll = byTitle || searching;
        var window = resolveAll ? candidates : candidates.Skip(offset).Take(limit).ToList();
        List<SeerrRequest> requests = [.. window.Select(item => item.Request)];
        await EnrichWithMediaMetadataAsync(instance, window,
            resolveAll ? TitleMetadataSlots : PageMetadataSlots, cancellationToken);

        if (searching) requests = requests.Where(filters!.MatchesSearch).ToList();
        int available = fullWindow ? rows.Count : offset + requests.Count;
        int total = resource?.PageInfo?.TotalResults ?? available;
        if (filtering) total = searching ? requests.Count : candidates.Count;
        if (byTitle)
        {
            titleSorting ??= new();
            string? TitleKey(SeerrRequest request) =>
                request.Title is null ? null : TitleSortKeyBuilder.Build(request.Title, titleSorting);
            requests = [.. SortByText(requests, TitleKey, descending)];
        }
        if (resolveAll) requests = [.. requests.Skip(offset).Take(limit)];

        // The endpoint accepts only pages whose full page * limit fits the upstream window.
        int maxPageable = MaxRequestWindow / limit * limit;
        if (fullWindow) maxPageable = Math.Min(maxPageable, rows.Count);
        return new SeerrRequestsResponse
        {
            Requests = requests,
            Requesters = requesters,
            FilteredWindowSize = filtering && resource?.PageInfo?.TotalResults > rows.Count ? rows.Count : null,
            Total = total,
            PageableTotal = Math.Min(total, maxPageable),
            Page = page,
            Limit = limit,
        };
    }

    private static IOrderedEnumerable<T> SortByText<T>(IEnumerable<T> rows, Func<T, string?> key, bool descending)
    {
        var populatedFirst = rows.OrderBy(row => string.IsNullOrWhiteSpace(key(row)));
        return descending
            ? populatedFirst.ThenByDescending(key, StringComparer.OrdinalIgnoreCase)
            : populatedFirst.ThenBy(key, StringComparer.OrdinalIgnoreCase);
    }

    // Write operations verified against the live Seerr instance: approve and decline are POSTs
    // to a status suffix, deletion uses the DELETE verb, and edits use a PUT whose body must
    // carry mediaType. All of them answer 404 "Request not found." for unknown request ids.
    public async Task ApproveRequestAsync(
        SeerrInstanceSettings instance,
        int requestId,
        CancellationToken cancellationToken)
    {
        await SendAsync(HttpMethod.Post, instance, $"/api/v1/request/{requestId}/approve", null, cancellationToken);
    }

    public async Task DeclineRequestAsync(
        SeerrInstanceSettings instance,
        int requestId,
        string? reason,
        CancellationToken cancellationToken)
    {
        SeerrDeclineResource? body = string.IsNullOrWhiteSpace(reason)
            ? null
            : new SeerrDeclineResource { Reason = reason.Trim() };

        await SendAsync(HttpMethod.Post, instance, $"/api/v1/request/{requestId}/decline", body, cancellationToken);
    }

    public async Task DeleteRequestAsync(
        SeerrInstanceSettings instance,
        int requestId,
        CancellationToken cancellationToken)
    {
        await SendAsync(HttpMethod.Delete, instance, $"/api/v1/request/{requestId}", null, cancellationToken);
    }

    public async Task UpdateRequestAsync(
        SeerrInstanceSettings instance,
        int requestId,
        SeerrRequestUpdateResource body,
        CancellationToken cancellationToken)
    {
        await SendAsync(HttpMethod.Put, instance, $"/api/v1/request/{requestId}", body, cancellationToken);
    }

    // The detail carries the editable fields (serverId, profileId, rootFolder, languageProfileId)
    // that the list omits; the edit flow reads it before sending the PUT.
    public async Task<SeerrRequestResource?> GetRequestDetailAsync(
        SeerrInstanceSettings instance,
        int requestId,
        CancellationToken cancellationToken)
    {
        return await GetAsync<SeerrRequestResource>(instance, $"/api/v1/request/{requestId}", cancellationToken);
    }

    // Server settings embed the arr api keys in plaintext; SeerrServerResource maps only the
    // display fields, so this projection is all the api ever forwards.
    public async Task<IReadOnlyList<SeerrServerResource>> GetServersAsync(
        SeerrInstanceSettings instance,
        string application,
        CancellationToken cancellationToken)
    {
        return await GetAsync<List<SeerrServerResource>>(
            instance,
            $"/api/v1/settings/{application}",
            cancellationToken) ?? [];
    }

    // The service route is what Seerr's own dialogs use: it answers the quality profiles of
    // both applications and the arr's real root folder list for one server, next to the
    // server's default profile and directory used as the edit preselection.
    public async Task<SeerrServiceResource?> GetServiceInfoAsync(
        SeerrInstanceSettings instance,
        string application,
        int serverId,
        CancellationToken cancellationToken)
    {
        return await GetAsync<SeerrServiceResource>(
            instance,
            $"/api/v1/service/{application}/{serverId}",
            cancellationToken);
    }

    public async Task<SeerrMediaMetadataResource?> GetMediaMetadataAsync(
        SeerrInstanceSettings instance,
        string type,
        int tmdbId,
        CancellationToken cancellationToken)
    {
        return await GetAsync<SeerrMediaMetadataResource>(
            instance,
            type == "tv" ? $"/api/v1/tv/{tmdbId}" : $"/api/v1/movie/{tmdbId}",
            cancellationToken);
    }

    // The request list carries no titles, posters or dates; Seerr's TMDB metadata proxy
    // supplies them per media id. Failures stay graceful and keep the slug fallback.
    private async Task EnrichWithMediaMetadataAsync(
        SeerrInstanceSettings instance,
        IReadOnlyList<(SeerrRequestResource Resource, SeerrRequest Request)> window,
        SemaphoreSlim[] slots,
        CancellationToken cancellationToken)
    {
        await Task.WhenAll(window.Select(async item =>
        {
            SeerrRequest request = item.Request;
            if (request.Type is not ("movie" or "tv")
                || !int.TryParse(item.Resource.Media?.TmdbId, out int tmdbId))
            {
                return;
            }

            var metadata = await GetListMetadataAsync(instance, request.Type, tmdbId, slots, cancellationToken);
            ApplyMetadata(request, metadata, tmdbId);
        }));
    }

    // Reuse the lookup that produced the poster URL, including across HTTP requests.
    public Task<SeerrMediaMetadataResource?> GetPosterMetadataAsync(
        SeerrInstanceSettings instance, string type, int tmdbId, CancellationToken token) =>
        GetListMetadataAsync(instance, type, tmdbId, PageMetadataSlots, token);

    private async Task<SeerrMediaMetadataResource?> GetListMetadataAsync(
        SeerrInstanceSettings instance, string type, int tmdbId, SemaphoreSlim[] slots, CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        var key = (instance.BaseUrl, instance.Id, type, tmdbId);
        if (cache is not null && cache.TryGetValue(key, out SeerrMediaMetadataResource? cached)) return cached;

        var slot = slots[(uint)key.GetHashCode() % slots.Length];
        await slot.WaitAsync(token);
        try
        {
            if (cache is not null && cache.TryGetValue(key, out cached)) return cached;

            SeerrMediaMetadataResource? metadata;
            try
            {
                metadata = await GetMediaMetadataAsync(instance, type, tmdbId, token);
            }
            catch (Exception error) when (error is HttpRequestException or JsonException or OperationCanceledException)
            {
                token.ThrowIfCancellationRequested();
                // A failed metadata lookup must not discard the request list or its fallback titles.
                return null;
            }

            if (metadata is not null) cache?.Set(key, metadata, TimeSpan.FromMinutes(10));
            return metadata;
        }
        finally
        {
            slot.Release();
        }
    }

    private static void ApplyMetadata(SeerrRequest request, SeerrMediaMetadataResource? metadata, int tmdbId)
    {
        if (metadata is null)
        {
            return;
        }

        string? title = metadata.Title ?? metadata.Name;
        if (!string.IsNullOrWhiteSpace(title))
        {
            request.Title = title;
        }

        if (!string.IsNullOrWhiteSpace(metadata.PosterPath))
        {
            // Posters render through this app's poster cache endpoint instead of TMDB directly.
            request.PosterPath = $"/api/requests/{request.Type}/poster/{tmdbId}";
        }

        if (request.Year is null)
        {
            request.Year = ParseDate(metadata.ReleaseDate ?? metadata.FirstAirDate)?.Year;
        }
    }

    private static (DateTimeOffset? RequestedAt, DateTimeOffset? ModifiedAt) RequestDates(SeerrRequestResource resource)
    {
        DateTimeOffset? created = ParseDate(resource.CreatedAt);
        DateTimeOffset? updated = ParseDate(resource.UpdatedAt);
        return (created, updated > created ? updated : null);
    }

    private static SeerrRequest MapRequest(SeerrRequestResource resource)
    {
        SeerrMediaResource? media = resource.Media;
        var dates = RequestDates(resource);

        return new SeerrRequest
        {
            Id = resource.Id ?? string.Empty,
            Status = MapStatus(resource.Status),
            Is4kRequest = resource.Is4k ?? resource.Is4kRequest ?? false,
            Type = MapType(resource.MediaType ?? resource.Type ?? media?.MediaType),
            RequestedBy = resource.RequestedBy?.DisplayName,
            RequestedAt = dates.RequestedAt,
            ModifiedAt = dates.ModifiedAt,
            Title = media?.Title ?? HumanizeSlug(media?.ExternalServiceSlug),
            PosterPath = media?.PosterPath ?? media?.CoverPath,
            Year = ResolveYear(media),
            Seasons = MapSeasons(resource.Seasons),
        };
    }

    // Tv requests list the seasons they cover; keep sorted distinct numbers and
    // report "no seasons" as null so movies and whole-series requests look alike.
    private static IReadOnlyList<int>? MapSeasons(List<SeerrSeasonResource>? seasons)
    {
        if (seasons is null || seasons.Count == 0)
        {
            return null;
        }

        int[] numbers = [.. seasons
            .Select((season) => season.SeasonNumber)
            .Where((number) => number.HasValue)
            .Select((number) => number!.Value)
            .Distinct()
            .Order()];

        return numbers.Length == 0 ? null : numbers;
    }

    // Seerr request lists carry no title, only an external service slug like
    // "a-wild-last-boss-appeared"; turn it into a readable sentence-case fallback.
    // Movie slugs are the bare numeric external id, not a name, and must never render.
    private static string? HumanizeSlug(string? slug)
    {
        if (string.IsNullOrWhiteSpace(slug))
        {
            return null;
        }

        string words = slug.Replace('-', ' ').Trim();
        if (words.Length == 0 || words.All(char.IsDigit))
        {
            return null;
        }

        return char.ToUpper(words[0], CultureInfo.InvariantCulture) + words[1..];
    }

    private static string MapStatus(string? wireStatus)
    {
        if (string.IsNullOrWhiteSpace(wireStatus))
        {
            return "unknown";
        }

        string value = wireStatus.Trim();
        if (StatusByWireValue.TryGetValue(value, out string? name))
        {
            return name;
        }

        return StatusNames.Contains(value) ? value.ToLowerInvariant() : "unknown";
    }

    private static string? MapType(string? rawType)
    {
        return rawType?.Trim().ToLowerInvariant() switch
        {
            "movie" => "movie",
            "tv" or "series" or "tvshow" => "tv",
            _ => null,
        };
    }

    private static DateTimeOffset? ParseDate(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        // Overseerr sends ISO 8601 timestamps; anything unparsable stays null.
        return DateTimeOffset.TryParse(
            value,
            CultureInfo.InvariantCulture,
            DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
            out DateTimeOffset parsed)
            ? parsed
            : null;
    }

    private static int? ResolveYear(SeerrMediaResource? media)
    {
        if (media is null)
        {
            return null;
        }

        foreach (string? dateValue in new string?[] { media.ReleaseDate, media.FirstAirDate })
        {
            if (ParseDate(dateValue) is DateTimeOffset parsed)
            {
                return parsed.Year;
            }
        }

        return null;
    }

    private async Task<T?> GetAsync<T>(
        SeerrInstanceSettings instance,
        string relativeUrl,
        CancellationToken cancellationToken)
    {
        using HttpRequestMessage request = new(HttpMethod.Get, $"{NormalizeBaseUrl(instance.BaseUrl)}{relativeUrl}");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        request.Headers.Add("X-Api-Key", instance.ApiKey);

        using HttpResponseMessage response = await httpClient.SendAsync(request, cancellationToken);
        response.EnsureSuccessStatusCode();

        return await response.Content.ReadFromJsonAsync<T>(cancellationToken);
    }

    // EnsureSuccessStatusCode carries the upstream status on the HttpRequestException, so the
    // endpoints can map Seerr's 404 "Request not found." to a distinguishable ProblemDetails.
    private async Task SendAsync(
        HttpMethod method,
        SeerrInstanceSettings instance,
        string relativeUrl,
        object? body,
        CancellationToken cancellationToken)
    {
        using HttpRequestMessage request = new(method, $"{NormalizeBaseUrl(instance.BaseUrl)}{relativeUrl}");
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        request.Headers.Add("X-Api-Key", instance.ApiKey);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        using HttpResponseMessage response = await httpClient.SendAsync(request, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    private static string NormalizeBaseUrl(string baseUrl)
    {
        return baseUrl.Trim().TrimEnd('/');
    }
}
