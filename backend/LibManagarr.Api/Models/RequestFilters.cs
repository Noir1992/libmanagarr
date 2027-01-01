using System.Globalization;
using Microsoft.AspNetCore.Mvc;

namespace LibManagarr.Api.Models;

public sealed class RequestFilters
{
    [FromQuery] public string[]? Statuses { get; init; }
    [FromQuery] public string[]? Requesters { get; init; }
    public string? MediaType { get; init; }
    public DateTimeOffset? RequestedFrom { get; init; }
    public DateTimeOffset? RequestedTo { get; init; }
    public DateTimeOffset? ModifiedFrom { get; init; }
    public DateTimeOffset? ModifiedTo { get; init; }
    public string? Search { get; init; }
    public bool? IncludeRequesters { get; init; }

    internal bool HasCriteria() => Statuses?.Length > 0 || Requesters?.Length > 0 || MediaType != null
        || RequestedFrom != null || RequestedTo != null || ModifiedFrom != null || ModifiedTo != null
        || !string.IsNullOrWhiteSpace(Search);

    internal bool Matches(SeerrRequest row) =>
        (Statuses is not { Length: > 0 } || Statuses.Contains(row.Status))
        && (Requesters is not { Length: > 0 } || Requesters.Contains(row.RequestedBy))
        && (MediaType == null || MediaType == row.Type)
        && InRange(row.RequestedAt, RequestedFrom, RequestedTo)
        && InRange(row.ModifiedAt, ModifiedFrom, ModifiedTo);

    private static bool InRange(DateTimeOffset? value, DateTimeOffset? from, DateTimeOffset? to) =>
        (from == null || value >= from) && (to == null || value <= to);

    internal bool MatchesSearch(SeerrRequest row) =>
        row.Title?.Contains(Search!.Trim(), StringComparison.OrdinalIgnoreCase) == true
        || row.Year?.ToString(CultureInfo.InvariantCulture).Contains(Search!.Trim(), StringComparison.Ordinal) == true;
}
