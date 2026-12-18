using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Clients;

public sealed partial class ArrQueueClient
{
    internal async Task GrabAsync(ArrInstanceSettings instance, int queueId, CancellationToken token)
    {
        using HttpRequestMessage request = new(HttpMethod.Post, $"{instance.BaseUrl.TrimEnd('/')}/api/v3/queue/grab/{queueId}");
        request.Headers.Add("X-Api-Key", instance.ApiKey);
        using var response = await client.SendAsync(request, token);
        response.EnsureSuccessStatusCode();
    }

    internal async Task<JsonNode> SendAsync(ArrInstanceSettings instance, string route, CancellationToken token,
        object? body = null, bool delete = false)
    {
        HttpMethod method = body is null ? HttpMethod.Get : HttpMethod.Post;
        if (delete) method = HttpMethod.Delete;
        using HttpRequestMessage request = new(method, $"{instance.BaseUrl.TrimEnd('/')}/api/v3/{route}");
        request.Headers.Add("X-Api-Key", instance.ApiKey);
        if (body is not null) request.Content = JsonContent.Create(body);
        using HttpResponseMessage response = await client.SendAsync(request, token);
        response.EnsureSuccessStatusCode();
        if (delete) return new JsonObject();
        return await response.Content.ReadFromJsonAsync<JsonNode>(token) ?? throw new JsonException();
    }

    internal async Task<JsonObject[]> ListAsync(ArrInstanceSettings instance, string route, CancellationToken token,
        object? body = null) =>
        (await SendAsync(instance, route, token, body)).AsArray().Select(item => item!.AsObject()).ToArray();

    internal async Task<JsonObject[]> FilesAsync(ArrInstanceSettings instance, string downloadId, CancellationToken token, bool includeExisting = false)
    {
        string route = $"manualimport?downloadId={Uri.EscapeDataString(downloadId)}";
        var items = await ListAsync(instance, includeExisting ? route + "&filterExistingFiles=false" : route, token);
        if (items.Any(item => string.IsNullOrWhiteSpace(item["path"]?.ToString())
            || item["downloadId"] is { } id && !string.Equals(id.ToString(), downloadId, StringComparison.OrdinalIgnoreCase)))
            throw new JsonException();
        return items.DistinctBy(item => item["path"]!.ToString()).ToArray();
    }

    internal async Task<ImportOptions> OptionsAsync(ArrInstanceSettings instance, bool series, CancellationToken token)
    {
        var media = await ListAsync(instance, series ? "series" : "movie?excludeLocalCovers=true", token);
        var qualities = await ListAsync(instance, "qualitydefinition", token);
        var languages = await ListAsync(instance, "language", token);
        return new(media.Select(m => new QueueOption(m["id"]!.GetValue<int>(),
                $"{m["title"]} ({m["year"]})")).OrderBy(m => m.Name).ToArray(),
            qualities.Select(q => Option(q["quality"]!)).ToArray(), languages.Select(Option).ToArray());
    }

    private static QueueOption Option(JsonNode item) => new(item["id"]!.GetValue<int>(), item["name"]!.ToString());

    internal async Task<QueueOption[]> EpisodesAsync(ArrInstanceSettings instance, int seriesId, CancellationToken token) =>
        (await ListAsync(instance, $"episode?seriesId={seriesId}", token))
            .OrderBy(e => e["seasonNumber"]!.GetValue<int>())
            .ThenBy(e => e["episodeNumber"]!.GetValue<int>())
            .Select(e => new QueueOption(e["id"]!.GetValue<int>(),
                $"{e["seasonNumber"]}x{e["episodeNumber"]!.GetValue<int>():00} · {e["title"]}",
                e["seasonNumber"]!.GetValue<int>())).ToArray();

    // A timed-out POST may have reached ARR. Match the complete file set, ignoring old attempts.
    internal async Task<int?> FindImportAsync(ArrInstanceSettings instance, string downloadId,
        IEnumerable<JsonObject> files, DateTimeOffset submitted, CancellationToken token)
    {
        var paths = files.Select(f => f["path"]!.ToString()).ToHashSet(StringComparer.Ordinal);
        var commands = await ListAsync(instance, "command", token);
        foreach (var command in commands.OrderByDescending(c => c["id"]?.GetValue<int>()))
        {
            if (command["name"]?.ToString() != "ManualImport" || command["body"]?["files"] is not JsonArray candidates)
                continue;
            if (DateTimeOffset.TryParse(command["queued"]?.ToString(), CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal, out var queued) && queued < submitted.AddSeconds(-5))
                continue;
            if (candidates.Count == paths.Count && candidates.All(f => f?["downloadId"]?.ToString() == downloadId)
                && paths.SetEquals(candidates.Select(f => f!["path"]!.ToString())))
                return command["id"]?.GetValue<int>();
        }
        return null;
    }

    // History records distinguish a completed command from an actual import, including multi-episode files.
    internal async Task<List<JsonObject>> HistoryAsync(ArrInstanceSettings instance, string downloadId, CancellationToken token)
    {
        List<JsonObject> history = [];
        for (int page = 1; page <= 100; page++)
        {
            var data = await SendAsync(instance,
                $"history?downloadId={Uri.EscapeDataString(downloadId)}&pageSize=100&page={page}&sortKey=date&sortDirection=descending", token);
            var records = data["records"]!.AsArray();
            history.AddRange(records.Select(record => record!.AsObject()));
            if (history.Count >= data["totalRecords"]!.GetValue<int>()) return history;
            if (records.Count == 0) break;
        }
        throw new JsonException();
    }
}
