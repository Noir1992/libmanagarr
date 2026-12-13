using System.Text.Json;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Tests.Services;

public sealed class ArrDownloadEventTests
{
    [Theory]
    [InlineData("sonarr-tracked-grab.json", ArrApplicationKind.Sonarr)]
    [InlineData("sonarr-tracked-download.json", ArrApplicationKind.Sonarr)]
    [InlineData("sonarr-manual-intervention.json", ArrApplicationKind.Sonarr)]
    [InlineData("sonarr-season-import-complete.json", ArrApplicationKind.Sonarr)]
    [InlineData("radarr-tracked-grab.json", ArrApplicationKind.Radarr)]
    [InlineData("radarr-tracked-download.json", ArrApplicationKind.Radarr)]
    [InlineData("radarr-manual-intervention.json", ArrApplicationKind.Radarr)]
    public async Task RealTrackedPayloadsRetainDownloadIdentityAndAllAffectedEpisodes(string fixture, ArrApplicationKind kind)
    {
        using JsonDocument document = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "arr-webhooks", fixture)));
        ArrDownloadEvent value = Assert.IsType<ArrDownloadEvent>(ArrDownloadEvent.Parse(kind, document.RootElement));
        Assert.Equal(2, value.MediaId);
        Assert.Equal(40, value.DownloadId!.Length);
        if (kind == ArrApplicationKind.Sonarr && value.Type != "Download") Assert.Equal(37, value.EpisodeIds.Length);
        if (fixture.Contains("season-import", StringComparison.Ordinal))
        {
            Assert.Equal(37, value.FileIds.Length);
            Assert.Equal(37, value.EpisodeIds.Length);
            Assert.Null(value.IsUpgrade);
        }
    }

    [Theory]
    [InlineData("sonarr-grab.json", ArrApplicationKind.Sonarr, "Grab", false)]
    [InlineData("sonarr-download.json", ArrApplicationKind.Sonarr, "Download", false)]
    [InlineData("sonarr-upgrade.json", ArrApplicationKind.Sonarr, "Download", true)]
    [InlineData("sonarr-import-complete.json", ArrApplicationKind.Sonarr, "Download", null)]
    [InlineData("radarr-grab.json", ArrApplicationKind.Radarr, "Grab", false)]
    [InlineData("radarr-download.json", ArrApplicationKind.Radarr, "Download", false)]
    [InlineData("radarr-upgrade.json", ArrApplicationKind.Radarr, "Download", true)]
    public async Task ParsesRecordedRealPayloadsWithoutInventingCorrelation(string fixture, ArrApplicationKind kind, string type, bool? upgrade)
    {
        using JsonDocument document = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "arr-webhooks", fixture)));
        ArrDownloadEvent value = Assert.IsType<ArrDownloadEvent>(ArrDownloadEvent.Parse(kind, document.RootElement));
        Assert.Equal(type, value.Type);
        Assert.Equal(2, value.MediaId);
        Assert.Null(value.DownloadId);
        Assert.NotEmpty(value.EpisodeIds);
        if (type == "Download")
        {
            Assert.Equal(upgrade, value.IsUpgrade);
            Assert.NotEmpty(value.FileIds);
        }
        Assert.Equal(64, value.Fingerprint.Length);
    }

    [Theory]
    [InlineData("{\"eventType\":\"Test\"}")]
    [InlineData("{\"eventType\":\"Health\"}")]
    [InlineData("{\"eventType\":\"Download\",\"series\":{\"id\":\"2\"}}")]
    [InlineData("{\"eventType\":\"Grab\",\"series\":{\"id\":2},\"episodes\":[{\"id\":-1}]}")]
    [InlineData("{\"eventType\":\"MovieDelete\",\"series\":{\"id\":2}}")]
    public void IgnoresUnusableOrIrrelevantPayloads(string json)
    {
        using JsonDocument document = JsonDocument.Parse(json);
        Assert.Null(ArrDownloadEvent.Parse(ArrApplicationKind.Sonarr, document.RootElement));
    }
}
