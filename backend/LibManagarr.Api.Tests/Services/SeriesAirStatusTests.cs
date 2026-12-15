using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Tests.Services;

public sealed class SeriesAirStatusTests
{
    private static readonly DateTimeOffset Premiere = new(2026, 1, 1, 20, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Resolve_ShouldChangeAtPremiereAndFinaleWithoutChangingTheSnapshot()
    {
        DateTimeOffset finale = Premiere.AddDays(7);
        SonarrSeriesSnapshot series = new() { Status = "continuing", Seasons = [Season(1, Premiere, finale)] };

        Assert.Equal("continuing", SeriesAirStatus.Resolve(series, Premiere.AddTicks(-1)));
        Assert.Equal("running", SeriesAirStatus.Resolve(series, Premiere));
        Assert.Equal("running", SeriesAirStatus.Resolve(series, finale.AddTicks(-1)));
        Assert.Equal("continuing", SeriesAirStatus.Resolve(series, finale));
        Assert.Equal("continuing", series.Status);
    }

    [Fact]
    public void Resolve_ShouldOnlyCountUndatedEpisodesAfterTheHighestAiredNumber()
    {
        SonarrSeasonSnapshot season = Season(1, null, Premiere);
        SonarrSeriesSnapshot series = new() { Status = "continuing", Seasons = [season] };

        Assert.Equal("continuing", SeriesAirStatus.Resolve(series, Premiere));
        season.Episodes.Insert(0, new() { EpisodeNumber = 3 });
        Assert.Equal("running", SeriesAirStatus.Resolve(series, Premiere));
    }

    [Fact]
    public void Resolve_ShouldIgnoreOlderSeasonsSpecialsAndEmptySeasons()
    {
        SonarrSeriesSnapshot series = new()
        {
            Status = "continuing",
            Seasons = [Season(3), Season(2, Premiere.AddDays(1), Premiere.AddDays(8)),
                Season(1, Premiere, null), Season(0, Premiere, Premiere.AddDays(1))]
        };

        Assert.Equal("continuing", SeriesAirStatus.Resolve(series, Premiere));
        Assert.Equal("running", SeriesAirStatus.Resolve(series, Premiere.AddDays(1)));
    }

    [Fact]
    public void Resolve_ShouldKeepStatusWithoutRegularEpisodes()
    {
        SonarrSeriesSnapshot series = new() { Status = "continuing" };

        Assert.Equal("continuing", SeriesAirStatus.Resolve(series, Premiere));
        series.Seasons.Add(Season(0, Premiere, null));
        Assert.Equal("continuing", SeriesAirStatus.Resolve(series, Premiere));
        series.Seasons.Add(Season(1));
        Assert.Equal("continuing", SeriesAirStatus.Resolve(series, Premiere));
    }

    [Theory]
    [InlineData("ended", "ended")]
    [InlineData("upcoming", "upcoming")]
    [InlineData("deleted", "deleted")]
    [InlineData("Other", "Other")]
    [InlineData("Continuing", "running")]
    public void Resolve_ShouldOnlySplitContinuingRegardlessOfCase(string status, string expected)
    {
        SonarrSeriesSnapshot series = new() { Status = status, Seasons = [Season(1, Premiere, null)] };

        Assert.Equal(expected, SeriesAirStatus.Resolve(series, Premiere));
    }

    private static SonarrSeasonSnapshot Season(int number, params DateTimeOffset?[] dates) => new()
    {
        SeasonNumber = number,
        Episodes = dates.Select((date, index) => new SonarrEpisodeSnapshot
        {
            EpisodeNumber = index + 1, AirDateUtc = date
        }).ToList()
    };
}
