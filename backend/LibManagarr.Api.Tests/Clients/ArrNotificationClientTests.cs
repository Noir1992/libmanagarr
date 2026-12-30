using System.Net;
using System.Text.Json.Nodes;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Tests.Clients;

public sealed class ArrNotificationClientTests
{
    [Fact]
    public async Task ValidationFailureIncludesInstanceOperationStatusAndFieldMessagesWithoutEchoedValues()
    {
        ApiProblemException error = await FailureAsync(HttpStatusCode.BadRequest, """
            [{"propertyName":"Url","errorMessage":"Unable to send test message: Connection refused (localhost:18080)",
              "attemptedValue":"do-not-echo"},
             {"propertyName":"Name","errorMessage":"Already exists"}]
            """, "POST", "", Callback("http://localhost:18080"));

        Assert.Equal(502, error.StatusCode);
        Assert.Equal(WebhookIssueReason.RequestRejected, error.WebhookReason);
        Assert.Contains("ARR instance “My Sonarr” rejected creating the webhook (HTTP 400 BadRequest)", error.Detail);
        Assert.Contains("Url: Unable to send test message: Connection refused (localhost:18080)", error.Detail);
        Assert.Contains("Name: Already exists", error.Detail);
        Assert.Contains("its own container", error.Detail);
        Assert.DoesNotContain("do-not-echo", error.Detail);
    }

    [Theory]
    [InlineData("POST", "test", "testing the webhook")]
    [InlineData("PUT", "1", "updating the webhook")]
    [InlineData("DELETE", "1", "removing the webhook")]
    [InlineData("GET", "schema", "loading the webhook schema")]
    [InlineData("GET", "", "loading notification settings")]
    public async Task NonJsonFailureRetainsOperationAndHttpStatus(string method, string path, string operation)
    {
        ApiProblemException error = await FailureAsync(HttpStatusCode.BadGateway, "<html>proxy failure</html>", method, path);
        Assert.Contains(operation, error.Detail);
        Assert.Contains("HTTP 502 BadGateway", error.Detail);
        Assert.Contains("ARR did not provide a readable error message", error.Detail);
        Assert.DoesNotContain("<html>", error.Detail);
    }

    [Theory]
    [InlineData("{\"message\":\"Connection refused\",\"description\":\"private stack trace\"}", "Connection refused")]
    [InlineData("{\"detail\":\"Invalid URL\",\"title\":\"Bad Request\"}", "Invalid URL")]
    public async Task StructuredFailureUsesMessageWithoutStackTrace(string json, string expected)
    {
        ApiProblemException error = await FailureAsync(HttpStatusCode.InternalServerError, json, "POST", "test");
        Assert.Contains(expected, error.Detail);
        Assert.DoesNotContain("private stack trace", error.Detail);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.Forbidden)]
    public async Task AuthenticationFailureExplainsWhatToCheck(HttpStatusCode status)
    {
        ApiProblemException error = await FailureAsync(status, "", "GET", "");
        Assert.Contains("Check the API key and access permissions", error.Detail);
    }

    [Fact]
    public async Task FailureRedactsCredentialsAndVerificationHeaderEvenWhenArrEchoesThem()
    {
        JsonObject body = Callback("http://app:8080");
        body["fields"]!.AsArray().Add(new JsonObject
        {
            ["name"] = "headers",
            ["value"] = new JsonArray(new JsonObject { ["key"] = "X-Verification", ["value"] = "verification-secret" })
        });
        ApiProblemException error = await FailureAsync(HttpStatusCode.BadRequest,
            """[{"errorMessage":"api-secret webhook-secret verification-secret"}]""", "POST", "", body);
        Assert.Contains("[redacted] [redacted] [redacted]", error.Detail);
        Assert.DoesNotContain("-secret", error.Detail);
        Assert.DoesNotContain("its own container", error.Detail);
    }

    [Theory]
    [InlineData("null")]
    [InlineData("[null, 123, {\"errorMessage\":42}]")]
    [InlineData("{\"message\":false}")]
    public async Task UnexpectedErrorShapeUsesFallback(string json)
    {
        ApiProblemException error = await FailureAsync(HttpStatusCode.BadRequest, json, "POST", "test");
        Assert.Contains("HTTP 400 BadRequest", error.Detail);
        Assert.Contains("ARR did not provide a readable error message", error.Detail);
    }

    private static JsonObject Callback(string url) => new()
    {
        ["fields"] = new JsonArray(new JsonObject { ["name"] = "url", ["value"] = url })
    };

    private static async Task<ApiProblemException> FailureAsync(HttpStatusCode status, string json, string method,
        string path, JsonNode? body = null)
    {
        using HttpClient http = new(new ResponseHandler(status, json));
        ArrNotificationClient client = new(http);
        ArrInstanceSettings instance = new()
        {
            Name = "My Sonarr", BaseUrl = "http://arr.invalid", ApiKey = "api-secret", WebhookToken = "webhook-secret"
        };
        return await Assert.ThrowsAsync<ApiProblemException>(() => client.SendAsync(instance, new HttpMethod(method), path, body, default));
    }

    private sealed class ResponseHandler(HttpStatusCode status, string json) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent(json) });
    }
}
