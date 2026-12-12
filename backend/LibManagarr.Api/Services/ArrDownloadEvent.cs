using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

/// <summary>Only the fields needed for observations are retained. No raw payloads or credentials.</summary>
public sealed record ArrDownloadEvent(string Type, int MediaId, int[] EpisodeIds, string? DownloadId,
    int[] FileIds, bool? IsUpgrade, string? Release, string? DeleteReason,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    string[]? Messages = null)
{
    [System.Text.Json.Serialization.JsonIgnore]
    public string Fingerprint => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(this))));

    public static ArrDownloadEvent? Parse(ArrApplicationKind kind, JsonElement payload)
    {
        string? type = Text(payload, "eventType");
        if (type is not ("Grab" or "Download" or "ManualInteractionRequired" or "EpisodeFileDelete" or "MovieFileDelete" or "SeriesDelete" or "MovieDelete")) return null;
        bool sonarr = kind == ArrApplicationKind.Sonarr;
        if ((type is "MovieFileDelete" or "MovieDelete") && sonarr) return null;
        if ((type is "EpisodeFileDelete" or "SeriesDelete") && !sonarr) return null;
        int? media = Id(Property(payload, sonarr ? "series" : "movie"));
        if (media is null) return null;
        int[] episodes = sonarr ? Items(Property(payload, "episodes")).Select(Id).OfType<int>().Distinct().Order().ToArray() : [0];
        if (sonarr && episodes.Length == 0 && type != "SeriesDelete") return null;
        List<int> files = [];
        int? file = Id(Property(payload, sonarr ? "episodeFile" : "movieFile"));
        if (file.HasValue) files.Add(file.Value);
        if (sonarr) files.AddRange(Items(Property(payload, "episodeFiles")).Select(Id).OfType<int>());
        JsonElement upgrade = Property(payload, "isUpgrade");
        bool? isUpgrade = null;
        if (upgrade.ValueKind is JsonValueKind.True or JsonValueKind.False) isUpgrade = upgrade.GetBoolean();
        string[] messages = ArrQueueDetails.ReadMessages(payload, "downloadStatusMessages");
        return new(type, media.Value, episodes, Text(payload, "downloadId")?.ToUpperInvariant(),
            files.Distinct().Order().ToArray(), isUpgrade, Text(Property(payload, "release"), "releaseTitle"), Text(payload, "deleteReason"),
            messages.Length > 0 ? messages : null);
    }

    private static JsonElement Property(JsonElement value, string name) =>
        value.ValueKind == JsonValueKind.Object && value.TryGetProperty(name, out JsonElement property) ? property : default;
    private static string? Text(JsonElement value, string name)
    {
        JsonElement property = Property(value, name);
        return property.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(property.GetString()) ? property.GetString() : null;
    }
    private static int? Id(JsonElement value)
    {
        JsonElement id = Property(value, "id");
        return id.ValueKind == JsonValueKind.Number && id.TryGetInt32(out int number) && number > 0 ? number : null;
    }
    private static IEnumerable<JsonElement> Items(JsonElement value) => value.ValueKind == JsonValueKind.Array ? value.EnumerateArray() : [];
}
