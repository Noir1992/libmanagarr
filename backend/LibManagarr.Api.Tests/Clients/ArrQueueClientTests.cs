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
        var ids = await new ArrQueueClient(http).GetDownloadIdsAsync(kind,
            new() { BaseUrl = "http://arr.invalid/arr/", ApiKey = "test-key" }, default);
        Assert.Equal(2, calls);
        Assert.Equal(2, ids.Count);
        Assert.True(ids.Contains("JOB-A"));
        Assert.True(ids.Contains("job-b"));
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
        await Assert.ThrowsAnyAsync<Exception>(() => new ArrQueueClient(http).GetDownloadIdsAsync(ArrApplicationKind.Radarr,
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
            await Assert.ThrowsAnyAsync<Exception>(() => new ArrQueueClient(http).GetDownloadIdsAsync(ArrApplicationKind.Sonarr,
                new() { BaseUrl = "http://arr.invalid" }, default));
            Assert.Equal(2, calls);
        }
    }

    private static HttpResponseMessage Json(string json) => new(HttpStatusCode.OK) { Content = new StringContent(json) };

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(respond(request));
    }
}
