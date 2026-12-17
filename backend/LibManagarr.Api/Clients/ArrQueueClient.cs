using System.Globalization;
using System.Text.Json;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Clients;

/// <summary>Reads a complete queue snapshot; partial or invalid results must never settle a download.</summary>
public sealed partial class ArrQueueClient(HttpClient client)
{
    public async Task<ArrQueueSnapshot> GetQueueAsync(ArrApplicationKind kind, ArrInstanceSettings instance, CancellationToken token)
    {
        Dictionary<string, ArrQueueDetails> downloads = new(StringComparer.OrdinalIgnoreCase);
        List<ArrPendingRelease> pending = [];
        List<QueueEntry> entries = [];
        HashSet<int> queueIds = [];
        int? expected = null;
        string unknown = kind == ArrApplicationKind.Sonarr ? "includeUnknownSeriesItems" : "includeUnknownMovieItems";
        // Every queue row names its media, so the title, year and episode columns need no extra profile read.
        string include = kind == ArrApplicationKind.Sonarr ? "includeSeries=true&includeEpisode=true" : "includeMovie=true";
        for (int page = 1; page <= 1000; page++)
        {
            string url =
                $"{instance.BaseUrl.TrimEnd('/')}/api/v3/queue?page={page}&pageSize=100&sortKey=added&sortDirection=ascending&{unknown}=true&{include}";
            using HttpRequestMessage request = new(HttpMethod.Get, url);
            request.Headers.Add("X-Api-Key", instance.ApiKey);
            using HttpResponseMessage response = await client.SendAsync(request, token);
            response.EnsureSuccessStatusCode();
            using JsonDocument document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(token), cancellationToken: token);
            JsonElement root = document.RootElement;
            int total = root.GetProperty("totalRecords").GetInt32();
            JsonElement records = root.GetProperty("records");
            if (total < 0 || (expected.HasValue && expected != total) || records.ValueKind != JsonValueKind.Array)
                throw new JsonException("Incomplete ARR queue snapshot.");
            expected = total;
            foreach (JsonElement row in records.EnumerateArray())
            {
                if (Number(row, "id") is not int queueId || !queueIds.Add(queueId))
                    throw new JsonException("Missing or repeated ARR queue id.");
                ArrQueueDetails details = Details(row);
                details = details with { Messages = details.Messages?.Select(m => Services.QueueText.Safe(m, instance.ApiKey)).ToArray() };
                // The list keeps one row per record, so this happens before the download ids are grouped.
                entries.Add(Entry(kind, queueId, row, details));
                if (!row.TryGetProperty("downloadId", out JsonElement id) || id.ValueKind == JsonValueKind.Null)
                {
                    // Delay-profile releases have no download id and no Grab webhook yet.
                    int? mediaId = Number(row, kind == ArrApplicationKind.Sonarr ? "seriesId" : "movieId");
                    int? episodeId = kind == ArrApplicationKind.Sonarr ? Number(row, "episodeId") : 0;
                    if (mediaId > 0 && episodeId.HasValue && (details.Status is "delay" or "queued" or "paused"))
                        pending.Add(new(queueId, mediaId.Value, episodeId.Value, details));
                    continue;
                }
                if (id.ValueKind != JsonValueKind.String) throw new JsonException("Invalid ARR queue download id.");
                if (string.IsNullOrWhiteSpace(id.GetString())) continue;
                string downloadId = id.GetString()!;
                // Sonarr can return several episodes for one download. Import issues take precedence.
                if (!downloads.TryGetValue(downloadId, out ArrQueueDetails? previous)) downloads[downloadId] = details;
                else
                {
                    ArrQueueDetails selected = Priority(previous) > Priority(details) ? previous : details;
                    downloads[downloadId] = selected with
                    {
                        Messages = (previous.Messages ?? []).Concat(details.Messages ?? []).Distinct().ToArray()
                    };
                }
            }
            if (entries.Count == total) return new(downloads, pending, entries);
            if (entries.Count > total || records.GetArrayLength() == 0) throw new JsonException("Incomplete ARR queue snapshot.");
        }
        throw new JsonException("ARR queue snapshot exceeds the supported page limit.");
    }

    private static QueueEntry Entry(ArrApplicationKind kind, int queueId, JsonElement row, ArrQueueDetails details)
    {
        bool sonarr = kind == ArrApplicationKind.Sonarr;
        JsonElement media = Child(row, sonarr ? "series" : "movie");
        JsonElement episode = sonarr ? Child(row, "episode") : default;
        string state = details.GetQueueState();
        return new QueueEntry
        {
            QueueId = queueId,
            DownloadId = Text(row, "downloadId"),
            DownloadClient = Text(row, "downloadClient"),
            MediaId = Number(row, sonarr ? "seriesId" : "movieId") ?? Number(media, "id"),
            EpisodeId = Number(row, "episodeId") ?? Number(episode, "id"),
            // Even a pending release can already name its intended download client.
            PendingRelease = Text(row, "downloadId") is null
                && details.TrackedDownloadState is null && details.TrackedDownloadStatus is null
                && details.Status is "delay" or "downloadclientunavailable" or "fallback",
            ReleaseTitle = Text(row, "title"),
            MediaTitle = Text(media, "title"),
            Year = sonarr ? null : Number(media, "year"),
            SeasonNumber = sonarr ? Number(episode, "seasonNumber") : null,
            EpisodeNumber = sonarr ? Number(episode, "episodeNumber") : null,
            Languages = Names(row, "languages"),
            Quality = Text(Child(Child(row, "quality"), "quality"), "name"),
            CustomFormatScore = Number(row, "customFormatScore"),
            CustomFormatNames = Names(row, "customFormats"),
            Size = Bytes(row, "size"),
            SizeLeft = Bytes(row, "sizeleft") ?? Bytes(row, "sizeLeft"),
            State = state,
            Details = state == "unknown" ? details with { Status = Text(row, "status") } : details
        };
    }

    private static ArrQueueDetails Details(JsonElement row)
    {
        string? status = Text(row, "status")?.ToLowerInvariant();
        List<string> messages = [.. ArrQueueDetails.ReadMessages(row, "statusMessages")];
        string? error = Text(row, "errorMessage");
        if (error is not null) messages.Add(error);
        DateTimeOffset? until = status == "delay" && DateTimeOffset.TryParse(Text(row, "estimatedCompletionTime"),
            CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out DateTimeOffset date) ? date : null;
        return new(status, messages.Distinct().ToArray(), until,
            Text(row, "trackedDownloadState")?.ToLowerInvariant(), Text(row, "trackedDownloadStatus")?.ToLowerInvariant());
    }

    private static int Priority(ArrQueueDetails details) => details.GetActivityState() switch
    {
        "importBlocked" => 4,
        "importing" => 3,
        "importPending" => 2,
        "loading" => 1,
        _ => 0
    };

    private static string? Text(JsonElement row, string name) => row.ValueKind == JsonValueKind.Object
        && row.TryGetProperty(name, out JsonElement value) && value.ValueKind == JsonValueKind.String
        && !string.IsNullOrWhiteSpace(value.GetString()) ? value.GetString()!.Trim() : null;

    private static int? Number(JsonElement row, string name) => row.ValueKind == JsonValueKind.Object
        && row.TryGetProperty(name, out JsonElement value)
        && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out int number) ? number : null;

    private static long? Bytes(JsonElement row, string name) => row.ValueKind == JsonValueKind.Object
        && row.TryGetProperty(name, out JsonElement value)
        && value.ValueKind == JsonValueKind.Number && value.TryGetDecimal(out decimal number)
        && number is >= 0 and <= long.MaxValue && decimal.Truncate(number) == number ? (long)number : null;

    // Absent or oddly shaped nested objects read as missing rather than failing the whole snapshot.
    private static JsonElement Child(JsonElement row, string name) => row.ValueKind == JsonValueKind.Object
        && row.TryGetProperty(name, out JsonElement value) && value.ValueKind == JsonValueKind.Object ? value : default;

    private static IReadOnlyList<string> Names(JsonElement row, string name) =>
        row.ValueKind == JsonValueKind.Object && row.TryGetProperty(name, out JsonElement items) && items.ValueKind == JsonValueKind.Array
            ? [.. items.EnumerateArray().Select(item => Text(item, "name")).Where(text => text is not null).Select(text => text!)
                .Distinct(StringComparer.Ordinal)]
            : [];
}
