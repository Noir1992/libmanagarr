using System.Net;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Tests.Clients;

public sealed class ArrQueueClientTests
{
    [Theory]
    [InlineData(ArrApplicationKind.Sonarr, "includeUnknownSeriesItems")]
    [InlineData(ArrApplicationKind.Radarr, "includeUnknownMovieItems")]
    public async Task ReadsAllPagesWithInstanceAuthenticationAndCaseInsensitiveIds(ArrApplicationKind kind, string unknown)
    {
        int calls = 0;
        using HttpClient http = new(new Handler(request =>
        {
            calls++;
            Assert.Equal("test-key", Assert.Single(request.Headers.GetValues("X-Api-Key")));
            Assert.Equal("/arr/api/v3/queue", request.RequestUri!.AbsolutePath);
            Assert.Contains($"{unknown}=true", request.RequestUri.Query);
            Assert.Contains($"page={calls}&", request.RequestUri.Query);
            return Json(calls == 1
                ? """{"totalRecords":3,"records":[{"id":1,"downloadId":"job-a"},{"id":2,"downloadId":null}]}"""
                : """{"totalRecords":3,"records":[{"id":3,"downloadId":"JOB-B"}]}""");
        }));
        var snapshot = await new ArrQueueClient(http).GetQueueAsync(kind,
            new() { BaseUrl = "http://arr.invalid/arr/", ApiKey = "test-key" }, default);
        var ids = snapshot.Downloads;
        Assert.Equal(2, calls);
        Assert.Equal(3, snapshot.Entries.Count);
        Assert.Equal(2, ids.Count);
        Assert.True(ids.ContainsKey("JOB-A"));
        Assert.True(ids.ContainsKey("job-b"));
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("{\"totalRecords\":1,\"records\":[]}")]
    [InlineData("{\"totalRecords\":0,\"records\":[{\"id\":1,\"downloadId\":\"a\"}]}")]
    [InlineData("{\"totalRecords\":1,\"records\":[{}]}")]
    [InlineData("{\"totalRecords\":1,\"records\":[{\"id\":1,\"downloadId\":123}]}")]
    [InlineData("{\"totalRecords\":-1,\"records\":[]}")]
    public async Task RejectsMalformedOrIncompleteSnapshots(string json)
    {
        using HttpClient http = new(new Handler(_ => Json(json)));
        await Assert.ThrowsAnyAsync<Exception>(() => new ArrQueueClient(http).GetQueueAsync(ArrApplicationKind.Radarr,
            new() { BaseUrl = "http://arr.invalid" }, default));
    }

    [Theory]
    [InlineData("""{"downloadId":"job"}""")]
    [InlineData("""{"id":1,"downloadId":"other"}""")]
    public async Task RejectsMissingOrRepeatedQueueIdsOnLaterPages(string record)
    {
        int calls = 0;
        using HttpClient http = new(new Handler(_ => Json(++calls == 1
            ? """{"totalRecords":2,"records":[{"id":1,"downloadId":"job"}]}"""
            : """{"totalRecords":2,"records":[""" + record + "]}")));
        await Assert.ThrowsAsync<System.Text.Json.JsonException>(() => new ArrQueueClient(http)
            .GetQueueAsync(ArrApplicationKind.Radarr, new() { BaseUrl = "http://arr.invalid" }, default));
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task PreservesTheSpellingOfAnUnknownStatus()
    {
        using HttpClient http = new(new Handler(_ => Json("""{"totalRecords":1,"records":[{"id":7,"status":"movingFiles"}]}""")));
        var result = await new ArrQueueClient(http).GetQueueAsync(ArrApplicationKind.Sonarr,
            new() { BaseUrl = "http://arr.invalid" }, default);
        Assert.Equal("movingFiles", Assert.Single(result.Entries).Details.Status);
    }

    [Fact]
    public async Task FailedLaterPageAndChangingTotalNeverReturnPartialIds()
    {
        foreach (bool failed in new[] { true, false })
        {
            int calls = 0;
            using HttpClient http = new(new Handler(_ => ++calls == 1
                ? Json("""{"totalRecords":2,"records":[{"id":4,"downloadId":"a"}]}""")
                : failed ? new(HttpStatusCode.ServiceUnavailable) : Json("""{"totalRecords":1,"records":[]}""")));
            await Assert.ThrowsAnyAsync<Exception>(() => new ArrQueueClient(http).GetQueueAsync(ArrApplicationKind.Sonarr,
                new() { BaseUrl = "http://arr.invalid" }, default));
            Assert.Equal(2, calls);
        }
    }

    [Fact]
    public async Task ReadsQueueStatusRatherThanTrackedStateAndCombinesEpisodeRowsCaseInsensitively()
    {
        using HttpClient http = new(new Handler(_ => Json("""
            {"totalRecords":5,"records":[
                {"id":5,"downloadId":"waiting","status":"queued","trackedDownloadState":"downloading"},
                {"id":6,"downloadId":"active","status":"downloading"},
                {"id":7,"downloadId":"ACTIVE","status":"queued"},
                {"id":8,"downloadId":"paused","status":"Paused"},
                {"id":9,"downloadId":"unknown"}]}
            """)));
        var queue = await new ArrQueueClient(http).GetQueueAsync(ArrApplicationKind.Sonarr,
            new() { BaseUrl = "http://arr.invalid" }, default);
        Assert.Equal("queued", queue.Downloads["WAITING"].Status);
        Assert.Equal("downloading", queue.Downloads["active"].Status);
        Assert.Equal("paused", queue.Downloads["paused"].Status);
        Assert.Null(queue.Downloads["unknown"].Status);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task ReadsPendingDelayDeadlineAndAllReasonsWithoutInventingADownloadId(ArrApplicationKind kind)
    {
        using HttpClient http = new(new Handler(_ => Json("""
            {"totalRecords":3,"records":[
                {"id":42,"movieId":1,"seriesId":1,"episodeId":10,"status":"delay",
                 "estimatedCompletionTime":"2026-12-12T20:30:00Z",
                 "statusMessages":[{"title":"Waiting for preferred release","messages":["Delay profile","Delay profile"]},
                                   {"title":"Minimum age","messages":[]},null],"errorMessage":"Delay profile"},
                {"id":10,"downloadId":"paused","status":"paused","estimatedCompletionTime":"2026-12-12T20:30:00Z"},
                {"id":11,"downloadId":"invalid-date","status":"delay","estimatedCompletionTime":"invalid"}]}
            """)));
        var snapshot = await new ArrQueueClient(http).GetQueueAsync(kind,
            new() { BaseUrl = "http://arr.invalid" }, default);
        var pending = Assert.Single(snapshot.Pending);
        Assert.Equal(42, pending.QueueId);
        Assert.Equal(1, pending.MediaId);
        Assert.Equal(kind == ArrApplicationKind.Sonarr ? 10 : 0, pending.EpisodeId);
        Assert.Equal("delay", pending.Details.Status);
        Assert.Equal(DateTimeOffset.Parse("2026-12-12T20:30:00Z"), pending.Details.DelayedUntil);
        Assert.Equal(["Waiting for preferred release", "Delay profile", "Minimum age"], pending.Details.Messages ?? []);
        Assert.Null(snapshot.Downloads["paused"].DelayedUntil);
        Assert.Null(snapshot.Downloads["invalid-date"].DelayedUntil);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task RetainsImportStateWarningAndReasonsWhenSeveralEpisodesShareADownload(ArrApplicationKind kind)
    {
        using HttpClient http = new(new Handler(_ => Json("""
            {"totalRecords":2,"records":[
                {"id":12,"downloadId":"job","status":"completed","trackedDownloadState":"importPending",
                 "trackedDownloadStatus":"warning","statusMessages":[{"title":"Beyond.the.Boundary.S01E11",
                  "messages":["Not a Custom Format upgrade for existing episode file(s). New: (31000) do not improve on Existing: (31001)"]}]},
                {"id":13,"downloadId":"JOB","status":"downloading","trackedDownloadState":"downloading","trackedDownloadStatus":"ok"}]}
            """)));
        var snapshot = await new ArrQueueClient(http).GetQueueAsync(kind,
            new() { BaseUrl = "http://arr.invalid" }, default);
        var entry = Assert.Single(snapshot.Downloads).Value;
        Assert.Equal("completed", entry.Status);
        Assert.Equal("importpending", entry.TrackedDownloadState);
        Assert.Equal("warning", entry.TrackedDownloadStatus);
        Assert.Equal("importBlocked", entry.GetActivityState());
        Assert.Contains("Not a Custom Format upgrade for existing episode file(s). New: (31000) do not improve on Existing: (31001)",
            entry.Messages ?? []);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr, "includeSeries=true", "includeEpisode=true")]
    [InlineData(ArrApplicationKind.Radarr, "includeMovie=true")]
    public async Task AsksForTheMediaObjectsTheQueueListShowsInItsOwnColumns(ArrApplicationKind kind, params string[] includes)
    {
        using HttpClient http = new(new Handler(request =>
        {
            foreach (string include in includes) Assert.Contains(include, request.RequestUri!.Query);
            return Json("""{"totalRecords":0,"records":[]}""");
        }));
        await new ArrQueueClient(http).GetQueueAsync(kind, new() { BaseUrl = "http://arr.invalid" }, default);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task ReadsRemainingBytesIncludingZeroAndKeepsMissingSizesUnknown(ArrApplicationKind kind)
    {
        using HttpClient http = new(new Handler(_ => Json("""
            {"totalRecords":4,"records":[
                {"id":1,"size":8589934592.0,"sizeleft":4294967296.0},
                {"id":2,"size":100,"sizeLeft":0},
                {"id":3,"size":100},
                {"id":4,"size":-1,"sizeleft":"unknown"}]}
            """)));
        var snapshot = await new ArrQueueClient(http).GetQueueAsync(kind, new() { BaseUrl = "http://arr.invalid" }, default);
        Assert.Equal(8589934592L, snapshot.Entries[0].Size);
        Assert.Equal(4294967296L, snapshot.Entries[0].SizeLeft);
        Assert.Equal(0L, snapshot.Entries[1].SizeLeft);
        Assert.Null(snapshot.Entries[2].SizeLeft);
        Assert.Null(snapshot.Entries[3].Size);
        Assert.Null(snapshot.Entries[3].SizeLeft);
    }

    [Fact]
    public async Task KeepsEveryRecordOnItsOwnListRowWhileTheLibraryStillGroupsOneDownload()
    {
        using HttpClient http = new(new Handler(_ => Json("""
            {"totalRecords":4,"records":[
                {"id":1,"downloadId":"job","series":{"title":"Beyond the Boundary"},"episode":{"seasonNumber":2,"episodeNumber":7},
                 "title":"Beyond.the.Boundary.S02E07","languages":[{"id":1,"name":"German"},{"id":1,"name":"German"}],
                 "quality":{"quality":{"id":4,"name":"WEBDL-1080p"}},"customFormatScore":0,"customFormats":[{"id":1,"name":"Remux 1080p"}],
                 "size":1073741824,"status":"downloading"},
                {"id":2,"downloadId":"JOB","episode":{"seasonNumber":0,"episodeNumber":3},"status":"completed",
                 "trackedDownloadState":"importPending","trackedDownloadStatus":"warning","customFormatScore":-12},
                {"id":3,"downloadId":"job","episode":{"seasonNumber":2,"episodeNumber":8},"status":"paused"},
                {"id":4,"title":"Deleted.Series.Pilot","seriesId":0,"status":"queued"}]}
            """)));
        var snapshot = await new ArrQueueClient(http).GetQueueAsync(ArrApplicationKind.Sonarr,
            new() { BaseUrl = "http://arr.invalid" }, default);
        Assert.Equal(4, snapshot.Entries.Count);
        var first = snapshot.Entries[0];
        Assert.Equal("Beyond the Boundary", first.MediaTitle);
        Assert.Equal((2, 7), (first.SeasonNumber, first.EpisodeNumber));
        Assert.Equal(["German"], first.Languages);
        Assert.Equal("WEBDL-1080p", first.Quality);
        Assert.Equal(0, first.CustomFormatScore);
        Assert.Equal(["Remux 1080p"], first.CustomFormatNames);
        Assert.Equal(1073741824, first.Size);
        Assert.Equal(-12, snapshot.Entries[1].CustomFormatScore);
        Assert.Equal((0, 3), (snapshot.Entries[1].SeasonNumber, snapshot.Entries[1].EpisodeNumber));
        // An unknown title has no media object; its release title and the missing score stay readable.
        Assert.Equal("Deleted.Series.Pilot", snapshot.Entries[3].ReleaseTitle);
        Assert.Null(snapshot.Entries[3].MediaTitle);
        Assert.Null(snapshot.Entries[3].CustomFormatScore);
        Assert.Empty(snapshot.Entries[3].Languages);
        Assert.Empty(snapshot.Pending);
        var grouped = Assert.Single(snapshot.Downloads);
        Assert.Equal("job", grouped.Key);
        Assert.Equal("importBlocked", grouped.Value.GetActivityState());
    }

    [Theory]
    [InlineData("""{"id":1,"downloadId":"job","status":"downloading"}""", "downloading")]
    [InlineData("""{"id":1,"downloadId":"job","status":"paused"}""", "paused")]
    [InlineData("""{"id":1,"downloadId":"job","status":"delay"}""", "delayed")]
    [InlineData("""{"id":1,"downloadId":"job","status":"queued"}""", "queued")]
    [InlineData("""{"id":1,"downloadId":"job","status":"failed"}""", "failed")]
    [InlineData("""{"id":1,"downloadId":"job","status":"warning"}""", "warning")]
    [InlineData("""{"id":1,"downloadId":"job","status":"completed","trackedDownloadState":"importing"}""", "importing")]
    [InlineData("""{"id":1,"downloadId":"job","status":"completed","trackedDownloadState":"importPending"}""", "importPending")]
    [InlineData("""{"id":1,"downloadId":"job","status":"completed","trackedDownloadState":"importPending","trackedDownloadStatus":"warning"}""",
        "importProblem")]
    [InlineData("""{"id":1,"downloadId":"job","trackedDownloadState":"importBlocked"}""", "importProblem")]
    [InlineData("""{"id":1,"downloadId":"job","status":"movingFiles"}""", "unknown")]
    [InlineData("""{"id":1,"downloadId":"job"}""", "unknown")]
    public async Task ResolvesTheListedStateFromTheImportRulesFirstAndTheRawStatusAfterwards(string record, string expected)
    {
        using HttpClient http = new(new Handler(_ => Json("""{"totalRecords":1,"records":[""" + record + "]}")));
        var snapshot = await new ArrQueueClient(http).GetQueueAsync(ArrApplicationKind.Radarr,
            new() { BaseUrl = "http://arr.invalid" }, default);
        Assert.Equal(expected, Assert.Single(snapshot.Entries).State);
    }

    private static HttpResponseMessage Json(string json) => new(HttpStatusCode.OK) { Content = new StringContent(json) };

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(respond(request));
    }
}
