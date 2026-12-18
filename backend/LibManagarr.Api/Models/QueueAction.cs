using System.Text.Json.Serialization;

namespace LibManagarr.Api.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record QueueGrab(ArrApplicationKind Application, string InstanceId, int QueueId, string ReleaseTitle, Guid ConnectionId);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record QueueSelection(ArrApplicationKind Application, string InstanceId, int[] QueueIds, string Action);
public sealed record QueueOption(int Id, string Name, int? Season = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ImportEdit(Guid FileId, int MediaId, int[] EpisodeIds, int QualityId, int[] LanguageIds, string? ReleaseGroup = null);
public sealed record ImportSuggestion(ImportEdit Edit, string Name, string[] Reasons, long? Size, int? CustomFormatScore);
public sealed record ImportOptions(QueueOption[] Media, QueueOption[] Qualities, QueueOption[] Languages);
public sealed record QueuePreview(Guid? Token, int[] Selected, QueueEntry[] Rows, bool Pending,
    ImportSuggestion[] Files, string? Error = null, string[]? FileNames = null);
public sealed record InstancePreview(QueuePreview[] Groups, ImportOptions? Options);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record QueueConfirmation(bool Blocklist = false, bool Search = false, string? ImportMode = null, bool RemoveFromClient = true);
public sealed record QueueOutcome(string State, int[] Succeeded, int? CommandId = null, Guid[]? Imported = null);
