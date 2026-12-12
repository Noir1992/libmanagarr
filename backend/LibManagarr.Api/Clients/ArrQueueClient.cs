using System.Globalization;
using System.Text.Json;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Clients;

/// <summary>Reads a complete queue snapshot; partial or invalid results must never settle a download.</summary>
public sealed class ArrQueueClient(HttpClient client)
{
    public async Task<ArrQueueSnapshot> GetQueueAsync(ArrApplicationKind kind, ArrInstanceSettings instance, CancellationToken token)
    {
        Dictionary<string, ArrQueueDetails> downloads = new(StringComparer.OrdinalIgnoreCase);
        List<ArrPendingRelease> pending = [];
        int read = 0;
        int? expected = null;
        string unknown = kind == ArrApplicationKind.Sonarr ? "includeUnknownSeriesItems" : "includeUnknownMovieItems";
        for (int page = 1; page <= 1000; page++)
        {
            string url = $"{instance.BaseUrl.TrimEnd('/')}/api/v3/queue?page={page}&pageSize=100&sortKey=added&sortDirection=ascending&{unknown}=true";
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
                bool hasDownloadId = row.TryGetProperty("downloadId", out JsonElement id);
                ArrQueueDetails details = Details(row);
                if (!hasDownloadId || id.ValueKind == JsonValueKind.Null)
                {
                    // Delay-profile releases have no download id and no Grab webhook yet.
                    int? queueId = Number(row, "id");
                    int? mediaId = Number(row, kind == ArrApplicationKind.Sonarr ? "seriesId" : "movieId");
                    int? episodeId = kind == ArrApplicationKind.Sonarr ? Number(row, "episodeId") : 0;
                    if (queueId.HasValue && mediaId > 0 && episodeId.HasValue && (details.Status is "delay" or "queued" or "paused"))
                        pending.Add(new(queueId.Value, mediaId.Value, episodeId.Value, details));
                    else if (!hasDownloadId) throw new JsonException("Invalid ARR queue entry without a download id or pending release identity.");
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
            read += records.GetArrayLength();
            if (read == total) return new(downloads, pending);
            if (read > total || records.GetArrayLength() == 0) throw new JsonException("Incomplete ARR queue snapshot.");
        }
        throw new JsonException("ARR queue snapshot exceeds the supported page limit.");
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

    private static int? Number(JsonElement row, string name) => row.TryGetProperty(name, out JsonElement value)
        && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out int number) ? number : null;
}
