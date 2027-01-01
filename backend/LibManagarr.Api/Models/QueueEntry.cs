namespace LibManagarr.Api.Models;

/// <summary>One queue record exactly as the instance reported it, so several episodes of one download keep their own row.</summary>
public sealed class QueueEntry
{
    public required int QueueId { get; init; }

    [System.Text.Json.Serialization.JsonIgnore]
    public string? DownloadId { get; init; }
    [System.Text.Json.Serialization.JsonIgnore]
    public string? DownloadClient { get; init; }
    public int? MediaId { get; init; }
    public int? EpisodeId { get; init; }
    [System.Text.Json.Serialization.JsonIgnore]
    public bool PendingRelease { get; init; }

    // Release title reported by the download client; the media title replaces it wherever the record is linked.
    public string? ReleaseTitle { get; init; }

    public string? MediaTitle { get; init; }

    public int? Year { get; init; }

    public int? SeasonNumber { get; init; }

    public int? EpisodeNumber { get; init; }

    public required IReadOnlyList<string> Languages { get; init; }

    public string? Quality { get; init; }

    // Absent where the instance reports no score at all, which stays apart from a scored zero.
    public int? CustomFormatScore { get; init; }

    public required IReadOnlyList<string> CustomFormatNames { get; init; }

    public long? Size { get; init; }

    public long? SizeLeft { get; init; }

    public required string State { get; init; }

    public required ArrQueueDetails Details { get; init; }
}

public sealed class QueueInstanceStatus
{
    public required string InstanceId { get; init; }

    public Guid? ConnectionId { get; init; }

    public required string Name { get; init; }

    public required ArrApplicationKind Application { get; init; }

    // Unloaded without an error means the first read of this instance has not landed yet.
    public required bool Loaded { get; init; }

    public required IReadOnlyList<QueueEntry> Entries { get; init; }

    public bool Stale { get; init; }

    public string? Error { get; init; }

    public DateTimeOffset? FetchedAt { get; init; }
}

public sealed class QueueResponse
{
    public required DateTimeOffset FetchedAt { get; init; }

    public required IReadOnlyList<QueueInstanceStatus> Instances { get; init; }
}

public sealed record QueueReadFailure(string Kind, string InstanceId);

public sealed class QueueCountResponse
{
    public List<QueueReadFailure> FailedReads { get; init; } = [];
    public int BlockedCount { get; init; }
    public required int Count { get; init; }

    // An instance that was not read is missing from the count, which the navigation then marks as outdated.
    public required bool Stale { get; init; }
}
