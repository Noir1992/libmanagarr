using System.Text.Json.Serialization;

namespace LibManagarr.Api.Models;

public sealed record TaskAttempt(DateTimeOffset StartedAt, bool Succeeded, long DurationMs);

public sealed class ScheduledTask : ScheduledTaskSettings
{
    public TaskAttempt? LastAttempt { get; set; }
    public string TaskKey { get; set; } = "";
    public long Revision { get; set; }
    public bool CanDisable { get; set; } = true;
    public bool CanRunManually { get; set; }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed class ScheduledTaskUpdateRequest
{
    public required long Revision { get; init; }
    public required bool Enabled { get; init; }
    public required ScheduleMode ScheduleMode { get; init; }
    public required ScheduleIntervalUnit IntervalUnit { get; init; }
    public required int IntervalValue { get; init; }
    public required int TimeHour { get; init; }
    public required int TimeMinute { get; init; }
    public required int EveryNDays { get; init; }
}
