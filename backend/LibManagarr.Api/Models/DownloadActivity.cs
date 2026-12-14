using System.Text.Json;

namespace LibManagarr.Api.Models;

/// <summary>Last observed activity, never an authoritative view of the download queue.</summary>
public sealed record DownloadActivity(string State, DateTimeOffset ObservedAt, bool Correlated, ArrQueueDetails? Queue = null);

public sealed class DownloadObservation
{
    public string Key { get; set; } = "";
    public int MediaId { get; set; }
    public int EpisodeId { get; set; }
    public string? DownloadId { get; set; }
    public string State { get; set; } = "loading";
    public DateTimeOffset ObservedAt { get; set; }
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset? QueueMissingSince { get; set; }
    public ArrQueueDetails? Queue { get; set; }
    public int? PendingQueueId { get; set; }
    public string? BaselineFile { get; set; }
    public int? FileId { get; set; }
    public HashSet<string> Deliveries { get; set; } = [];
}

/// <summary>Queue context for a tooltip; free-text messages are provided by ARR.</summary>
public sealed record ArrQueueDetails(string? Status = null, string[]? Messages = null, DateTimeOffset? DelayedUntil = null,
    string? TrackedDownloadState = null, string? TrackedDownloadStatus = null)
{
    public string? GetActivityState()
    {
        bool importIssue = TrackedDownloadStatus?.ToLowerInvariant() is "warning" or "error";
        return TrackedDownloadState?.ToLowerInvariant() switch
        {
            "importblocked" => "importBlocked",
            "importpending" => importIssue ? "importBlocked" : "importPending",
            "importing" => importIssue ? "importBlocked" : "importing",
            _ => Status switch
            {
                // Transfer completion is not an import confirmation. Keep observing this attempt.
                "completed" => importIssue ? "importBlocked" : "importPending",
                "queued" or "paused" or "delay" => "queued",
                "downloading" => "loading",
                _ => null
            }
        };
    }

    /// <summary>
    /// Queue list state: the import rules of <see cref="GetActivityState"/> first, then the raw queue status so a
    /// paused or delayed transfer reads as such in its cell instead of collapsing into "queued".
    /// </summary>
    public string GetQueueState() => GetActivityState() switch
    {
        "importBlocked" => "importProblem",
        "importing" => "importing",
        "importPending" => "importPending",
        "loading" => "downloading",
        "queued" => Status switch
        {
            "paused" => "paused",
            "delay" => "delayed",
            _ => "queued"
        },
        _ => Status switch
        {
            "failed" => "failed",
            "warning" => "warning",
            "downloading" => "downloading",
            "paused" => "paused",
            "delay" => "delayed",
            "queued" => "queued",
            _ => "unknown"
        }
    };

    public static string[] ReadMessages(JsonElement payload, string property)
    {
        List<string> messages = [];
        if (!payload.TryGetProperty(property, out JsonElement groups) || groups.ValueKind != JsonValueKind.Array) return [];
        foreach (JsonElement group in groups.EnumerateArray().Where(g => g.ValueKind == JsonValueKind.Object))
        {
            if (group.TryGetProperty("title", out JsonElement title) && title.ValueKind == JsonValueKind.String
                && !string.IsNullOrWhiteSpace(title.GetString())) messages.Add(title.GetString()!.Trim());
            if (group.TryGetProperty("messages", out JsonElement items) && items.ValueKind == JsonValueKind.Array)
                messages.AddRange(items.EnumerateArray().Where(item => item.ValueKind == JsonValueKind.String)
                    .Select(item => item.GetString()!.Trim()).Where(item => item.Length > 0));
        }
        return messages.Distinct().ToArray();
    }
}

public sealed record ArrPendingRelease(int QueueId, int MediaId, int EpisodeId, ArrQueueDetails Details);

/// <summary><see cref="Entries"/> keeps every record on its own row; <see cref="Downloads"/> stays the grouped view the library reconciles against.</summary>
public sealed record ArrQueueSnapshot(IReadOnlyDictionary<string, ArrQueueDetails> Downloads, IReadOnlyList<ArrPendingRelease> Pending,
    IReadOnlyList<QueueEntry> Entries);
