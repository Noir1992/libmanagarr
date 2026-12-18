using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Nodes;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

// The browser can edit identifiers only. Paths and ARR-specific metadata always come from the original download.
internal sealed class QueueImport(ArrQueueClient client, ArrInstanceSettings instance, string downloadId,
    bool series, ImportOptions options, JsonObject[] items)
{
    private static readonly string[] ProposalFields =
        [ "path", "size", "quality", "languages", "releaseGroup", "indexerFlags", "releaseType", "rejections" ];

    private readonly Dictionary<Guid, JsonObject> originals = items.ToDictionary(_ => Guid.NewGuid());
    private readonly ConcurrentDictionary<int, QueueOption[]> episodes = new();
    private readonly Dictionary<Guid, JsonObject> suggestions = [];
    public Dictionary<Guid, JsonObject> Checked { get; private set; } = [];

    public async Task<QueueOption[]> EpisodesAsync(int id, CancellationToken token)
    {
        if (!series || options.Media.All(m => m.Id != id)) throw new QueueActionException("invalid");
        if (episodes.TryGetValue(id, out var cached)) return cached;
        return episodes[id] = await client.EpisodesAsync(instance, id, token);
    }

    private static int[] Ids(JsonNode? list) => list?.AsArray().Select(i => i!["id"]!.GetValue<int>()).ToArray() ?? [];

    private static T? Number<T>(JsonNode? node) where T : struct =>
        node is JsonValue json && json.TryGetValue<T>(out var value) ? value : null;

    public ImportSuggestion[] Describe() => originals.Select(pair =>
    {
        JsonObject file = suggestions.GetValueOrDefault(pair.Key, pair.Value);
        var edit = new ImportEdit(pair.Key,
            (series ? file["seriesId"] ?? file["series"]?["id"] : file["movie"]?["id"] ?? file["movieId"])?.GetValue<int>() ?? 0,
            Ids(file["episodes"]), file["quality"]?["quality"]?["id"]?.GetValue<int>() ?? 0, Ids(file["languages"]),
            file["releaseGroup"] is JsonValue group && group.TryGetValue<string>(out var text) ? text : "");
        string path = pair.Value["path"]!.ToString();
        string name = Path.GetFileName(path.Replace('\\', '/'));
        string[] reasons = file["rejections"]?.AsArray().Select(r => QueueText.Safe(r?["reason"]?.ToString() ?? "", instance.ApiKey)).ToArray() ?? [];
        long? size = Number<long>(file["size"] ?? pair.Value["size"]);
        int? score = Number<int>(file["customFormatScore"] ?? pair.Value["customFormatScore"]);
        return new ImportSuggestion(edit, name, reasons, size is >= 0 ? size : null, score);
    }).ToArray();

    public async Task EnsureCurrentAsync(CancellationToken token)
    {
        var current = await client.FilesAsync(instance, downloadId, token);
        if (current.Length != originals.Count || originals.Values.Any(before => !current.Any(after =>
            SameProposal(before, after)))) throw new QueueActionException("changed");
    }

    private static bool SameProposal(JsonObject a, JsonObject b) =>
        ProposalFields.All(key => JsonNode.DeepEquals(a[key], b[key]))
        && JsonNode.DeepEquals(a["movie"]?["id"], b["movie"]?["id"])
        && JsonNode.DeepEquals(a["series"]?["id"], b["series"]?["id"])
        && Ids(a["episodes"]).SequenceEqual(Ids(b["episodes"]));

    private static JsonObject Choice(QueueOption[] values, int id)
    {
        QueueOption value = values.FirstOrDefault(q => q.Id == id) ?? throw new QueueActionException("invalid");
        return new() { ["id"] = id, ["name"] = value.Name };
    }

    private async Task<JsonObject> PrepareAsync(ImportEdit edit, CancellationToken token)
    {
        if (!originals.TryGetValue(edit.FileId, out var source) || options.Media.All(m => m.Id != edit.MediaId)
            || edit.LanguageIds is not { Length: > 0 } || edit.EpisodeIds is null || edit.QualityId <= 0
            || edit.ReleaseGroup is { Length: > 200 })
            throw new QueueActionException("invalid");
        JsonObject file = new();
        foreach (string key in new[] { "path", "releaseGroup", "indexerFlags", "releaseType", "quality" })
            if (source[key] is { } value) file[key] = value.DeepClone();
        file["downloadId"] = downloadId;
        // Older clients omit the field. Only a supplied blank value clears the proposal.
        if (edit.ReleaseGroup?.Trim() is { } releaseGroup)
        {
            if (releaseGroup.Length > 0) file["releaseGroup"] = releaseGroup;
            else file.Remove("releaseGroup");
        }
        file["quality"] ??= new JsonObject();
        if (file["quality"]!["quality"]?["id"]?.GetValue<int>() != edit.QualityId)
            file["quality"]!["quality"] = Choice(options.Qualities, edit.QualityId);
        file["languages"] = new JsonArray(edit.LanguageIds.Distinct().Select(id => Choice(options.Languages, id)).ToArray());
        file[series ? "seriesId" : "movieId"] = edit.MediaId;
        if (series)
        {
            var available = await EpisodesAsync(edit.MediaId, token);
            var selected = available.Where(e => edit.EpisodeIds.Contains(e.Id)).ToArray();
            if (selected.Length == 0 || selected.Length != edit.EpisodeIds.Length) throw new QueueActionException("invalid");
            file["episodeIds"] = JsonSerializer.SerializeToNode(edit.EpisodeIds);
            file["seasonNumber"] = selected[0].Season;
        }
        return file;
    }

    public async Task RecheckAsync(ImportEdit[] edits, CancellationToken token)
    {
        if (edits is not { Length: > 0 } || edits.Any(e => e is null) || edits.DistinctBy(e => e.FileId).Count() != edits.Length)
            throw new QueueActionException("invalid");
        Dictionary<Guid, JsonObject> files = [];
        foreach (var edit in edits) files.Add(edit.FileId, await PrepareAsync(edit, token));
        Checked = [];
        var updated = await client.ListAsync(instance, "manualimport", token, files.Values);
        if (updated.Length != files.Count) throw new JsonException();
        foreach (var (id, file) in files)
        {
            var result = updated.Single(r => JsonNode.DeepEquals(r["path"], file["path"]));
            suggestions[id] = result;
            foreach (string key in new[] { "quality", "languages", "releaseGroup", "indexerFlags", "releaseType" })
                if (result[key] is { } value) file[key] = value.DeepClone();
            file["folderName"] = originals[id]["folderName"]?.DeepClone();
            if (series)
            {
                file.Remove("seasonNumber");
                file["episodeIds"] = JsonSerializer.SerializeToNode(Ids(result["episodes"]));
                file["episodeFileId"] = originals[id]["episodeFileId"]?.DeepClone();
            }
            else file["movieId"] = (result["movie"]?["id"] ?? result["movieId"])?.DeepClone();
        }
        Checked = files;
    }

    public void Validate()
    {
        if (Checked.Count == 0 || Describe().Any(f => Checked.ContainsKey(f.Edit.FileId)
            && (f.Edit.MediaId <= 0 || f.Edit.QualityId <= 0 || f.Edit.LanguageIds.Length == 0
                || series && f.Edit.EpisodeIds.Length == 0))) throw new QueueActionException("invalid");
    }

    public QueueOutcome Result(List<JsonObject> history, int baseline, QueueEntry[] selected, int? commandId)
    {
        var events = history.Where(h => h["id"]!.GetValue<int>() > baseline
            && string.Equals(h["downloadId"]?.ToString(), downloadId, StringComparison.OrdinalIgnoreCase)
            && string.Equals(h["eventType"]?.ToString(), "downloadFolderImported", StringComparison.OrdinalIgnoreCase)).ToArray();
        HashSet<int> confirmed = [];
        List<Guid> imported = [];
        foreach (var (id, file) in Checked)
        {
            int[] targets = series ? file["episodeIds"]!.Deserialize<int[]>()! : [file["movieId"]!.GetValue<int>()];
            int[] matched = targets.Where(target => events.Any(h =>
                (h["data"]?["droppedPath"] ?? h["data"]?["DroppedPath"])?.ToString() == file["path"]!.ToString()
                && h[series ? "episodeId" : "movieId"]?.GetValue<int>() == target
                && (!series || JsonNode.DeepEquals(h["seriesId"], file["seriesId"])))).ToArray();
            if (matched.Length == targets.Length) imported.Add(id);
            confirmed.UnionWith(matched);
        }
        bool complete = imported.Count == Checked.Count;
        // A single corrected assignment can intentionally differ from the original queue metadata.
        // For a pack, report only the episodes that were actually imported.
        var succeeded = selected.Where(row => selected.Length == 1 || !series
            ? complete : confirmed.Contains(row.EpisodeId ?? -1)).Select(row => row.QueueId).ToArray();
        return new(complete && succeeded.Length == selected.Length ? "success" : "unconfirmed", succeeded, commandId, imported.ToArray());
    }
}

internal static class QueueText
{
    public static string Safe(string value, string secret)
    {
        if (secret.Length > 0) value = value.Replace(secret, "…", StringComparison.Ordinal);
        // ARR rejection and status messages may quote absolute paths, including paths with spaces.
        int index = value.IndexOfAny(['/', '\\']);
        return index < 0 ? value : value[..index] + "…";
    }
}
