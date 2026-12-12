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
                ? """{"totalRecords":3,"records":[{"downloadId":"job-a"},{"downloadId":null}]}"""
                : """{"totalRecords":3,"records":[{"downloadId":"JOB-B"}]}""");
        }));
        var snapshot = await new ArrQueueClient(http).GetQueueAsync(kind,
            new() { BaseUrl = "http://arr.invalid/arr/", ApiKey = "test-key" }, default);
        var ids = snapshot.Downloads;
        Assert.Equal(2, calls);
        Assert.Equal(2, ids.Count);
        Assert.True(ids.ContainsKey("JOB-A"));
        Assert.True(ids.ContainsKey("job-b"));
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("{\"totalRecords\":1,\"records\":[]}")]
    [InlineData("{\"totalRecords\":0,\"records\":[{\"downloadId\":\"a\"}]}")]
    [InlineData("{\"totalRecords\":1,\"records\":[{}]}")]
    [InlineData("{\"totalRecords\":1,\"records\":[{\"downloadId\":123}]}")]
    [InlineData("{\"totalRecords\":-1,\"records\":[]}")]
    public async Task RejectsMalformedOrIncompleteSnapshots(string json)
    {
        using HttpClient http = new(new Handler(_ => Json(json)));
        await Assert.ThrowsAnyAsync<Exception>(() => new ArrQueueClient(http).GetQueueAsync(ArrApplicationKind.Radarr,
            new() { BaseUrl = "http://arr.invalid" }, default));
    }

    [Fact]
    public async Task FailedLaterPageAndChangingTotalNeverReturnPartialIds()
    {
        foreach (bool failed in new[] { true, false })
        {
            int calls = 0;
            using HttpClient http = new(new Handler(_ => ++calls == 1
                ? Json("""{"totalRecords":2,"records":[{"downloadId":"a"}]}""")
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
                {"downloadId":"waiting","status":"queued","trackedDownloadState":"downloading"},
                {"downloadId":"active","status":"downloading"},
                {"downloadId":"ACTIVE","status":"queued"},
                {"downloadId":"paused","status":"Paused"},
                {"downloadId":"unknown"}]}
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
                {"downloadId":"paused","status":"paused","estimatedCompletionTime":"2026-12-12T20:30:00Z"},
                {"downloadId":"invalid-date","status":"delay","estimatedCompletionTime":"invalid"}]}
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
                {"downloadId":"job","status":"completed","trackedDownloadState":"importPending",
                 "trackedDownloadStatus":"warning","statusMessages":[{"title":"Beyond.the.Boundary.S01E11",
                  "messages":["Not a Custom Format upgrade for existing episode file(s). New: (31000) do not improve on Existing: (31001)"]}]},
                {"downloadId":"JOB","status":"downloading","trackedDownloadState":"downloading","trackedDownloadStatus":"ok"}]}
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

    private static HttpResponseMessage Json(string json) => new(HttpStatusCode.OK) { Content = new StringContent(json) };

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(respond(request));
    }
}
