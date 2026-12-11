namespace LibManagarr.Api.Models;

/// <summary>Last observed activity, never an authoritative view of the download queue.</summary>
public sealed record DownloadActivity(string State, DateTimeOffset ObservedAt, bool Correlated);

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
    public string? BaselineFile { get; set; }
    public int? FileId { get; set; }
    public HashSet<string> Deliveries { get; set; } = [];
}
