using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public enum LibraryStatus
{
    Missing,
    Partial,
    Present
}

public static class LibraryAvailability
{
    public static LibraryStatus GetStatus(SonarrSeriesSnapshot series, DateTimeOffset now)
    {
        IEnumerable<SonarrEpisodeSnapshot> episodes = series.Seasons.SelectMany(season => season.Episodes);
        if (!episodes.Any(episode => episode.HasFile))
            return LibraryStatus.Missing;

        if (string.Equals(series.Status, SeriesAirStatus.Continuing, StringComparison.OrdinalIgnoreCase)
            || string.Equals(series.Status, SeriesAirStatus.Running, StringComparison.OrdinalIgnoreCase))
        {
            // Count regular seasons from their premiere. Specials have individual air dates.
            int latestAiredSeason = series.Seasons
                .Where(season => season.Episodes.Any(episode => episode.AirDateUtc <= now))
                .Max(season => (int?)season.SeasonNumber) ?? 0;
            episodes = series.Seasons
                .Where(season => season.SeasonNumber <= latestAiredSeason)
                .SelectMany(season => season.SeasonNumber > 0
                    ? season.Episodes
                    : season.Episodes.Where(episode => episode.AirDateUtc <= now));
        }

        return episodes.Any(episode => episode.Monitored && !episode.HasFile) ? LibraryStatus.Partial : LibraryStatus.Present;
    }

    public static string ToWireValue(this LibraryStatus status) => status switch
    {
        LibraryStatus.Present => "present",
        LibraryStatus.Partial => "partial",
        _ => "missing"
    };

    public static bool IsMissing(SonarrEpisodeSnapshot episode, DateTimeOffset now) =>
        !episode.HasFile && episode.AirDateUtc.HasValue && episode.AirDateUtc.Value <= now;
}
