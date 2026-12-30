using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using System.Net;

namespace LibManagarr.Api.Tests.Services;

public sealed class WebhookCheckTaskHandlerTests
{
    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, WebhookIssueReason.RequestRejected)]
    [InlineData(null, WebhookIssueReason.InstanceUnreachable)]
    public async Task ChecksSeerrEvenAfterStatusReportedUnconfigured(HttpStatusCode? status, WebhookIssueReason expected)
    {
        var settings = new FixedSettings(new()
        {
            Seerr = new() { Id = "one", BaseUrl = "http://seerr", ApiKey = "key", WebhookCallbackUrl = "http://app", WebhookConfigured = false }
        });
        TestWebhookIssues issues = new();
        using HttpClient http = new(new Failure(status));
        ArrWebhookOperations operations = new();
        WebhookCheckTaskHandler handler = new(settings,
            new(settings, new(http), operations, TimeProvider.System, issues.Check),
            new(settings, new(http), new(), operations, issues.Check), issues);
        await handler.ExecuteAsync(default);
        var issue = Assert.Single(issues.Items);
        Assert.Equal(ArrApplicationKind.Seerr, issue.Kind);
        Assert.Equal(expected, issue.Reason);
        Assert.Null(issue.Detail);
        issues.FailWrites = true;
        await Assert.ThrowsAsync<IOException>(() => handler.ExecuteAsync(default));
    }

    [Fact]
    public async Task CancellationDuringTestDoesNotRecordAnIssue()
    {
        TestWebhookIssues issues = new();
        using CancellationTokenSource source = new();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => issues.Check.RunAsync(ArrApplicationKind.Radarr, "id", "Movies", () =>
        {
            source.Cancel();
            return Task.FromCanceled<WebhookCheckFailure?>(source.Token);
        }, source.Token));
        Assert.Empty(issues.Items);
    }

    private sealed class Failure(HttpStatusCode? status) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            status is null ? throw new HttpRequestException("private") : Task.FromResult(new HttpResponseMessage(status.Value));
    }
}
