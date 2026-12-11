using System.Text.Json;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Clients;

/// <summary>Reads a complete queue snapshot; partial or invalid results must never settle a download.</summary>
public sealed class ArrQueueClient(HttpClient client)
{
    public async Task<IReadOnlySet<string>> GetDownloadIdsAsync(ArrApplicationKind kind, ArrInstanceSettings instance, CancellationToken token)
    {
        HashSet<string> ids = new(StringComparer.OrdinalIgnoreCase);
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
                JsonElement id = row.GetProperty("downloadId");
                if (id.ValueKind == JsonValueKind.Null) continue; // Pending releases have no client download id.
                if (id.ValueKind != JsonValueKind.String) throw new JsonException("Invalid ARR queue download id.");
                if (!string.IsNullOrWhiteSpace(id.GetString())) ids.Add(id.GetString()!);
            }
            read += records.GetArrayLength();
            if (read == total) return ids;
            if (read > total || records.GetArrayLength() == 0) throw new JsonException("Incomplete ARR queue snapshot.");
        }
        throw new JsonException("ARR queue snapshot exceeds the supported page limit.");
    }
}
