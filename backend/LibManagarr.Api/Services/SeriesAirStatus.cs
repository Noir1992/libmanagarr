using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public static class SeriesAirStatus
{
    public const string Continuing = "continuing";
    public const string Running = "running";

    // Both choices must survive a premiere or finale between snapshot syncs.
    public static IEnumerable<string> FilterOptions(string status) =>
        string.Equals(status, Continuing, StringComparison.OrdinalIgnoreCase)
            ? [Continuing, Running]
            : [status];

    public static string Resolve(SonarrSeriesSnapshot series, DateTimeOffset now)
    {
        if (!string.Equals(series.Status, Continuing, StringComparison.OrdinalIgnoreCase))
            return series.Status;

        SonarrSeasonSnapshot? current = series.Seasons
            .Where(season => season.SeasonNumber > 0 && season.Episodes.Count > 0)
            .MaxBy(season => season.SeasonNumber);
        if (current is null)
            return series.Status;

        int? lastAired = current.Episodes
            .Where(episode => episode.AirDateUtc <= now)
            .Max(episode => (int?)episode.EpisodeNumber);
        if (lastAired is null)
            return series.Status;

        bool pending = current.Episodes.Any(episode =>
            episode.AirDateUtc > now || (episode.AirDateUtc is null && episode.EpisodeNumber > lastAired));
        return pending ? Running : series.Status;
    }
}
