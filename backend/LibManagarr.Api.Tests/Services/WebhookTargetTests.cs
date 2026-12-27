using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.Configuration;

namespace LibManagarr.Api.Tests.Services;

public sealed class WebhookTargetTests
{
    [Theory]
    [InlineData(null, null)]
    [InlineData("  ", null)]
    [InlineData("http://libmanagarr:8080/", "http://libmanagarr:8080")]
    [InlineData(" https://app.test/base/ ", "https://app.test/base")]
    public void ReadsOptionalDeploymentCallback(string? value, string? expected)
    {
        using ConfigurationManager config = new() { ["Webhooks:CallbackBaseUrl"] = value };
        Assert.Equal(expected, WebhookTarget.DeploymentBaseUrl(config));
    }

    [Theory]
    [InlineData("invalid")]
    [InlineData("file:///tmp")]
    [InlineData("http://user@app")]
    [InlineData("https://app?key=value")]
    [InlineData("https://app#fragment")]
    public void RejectsInvalidDeploymentCallback(string value)
    {
        using ConfigurationManager config = new() { ["Webhooks:CallbackBaseUrl"] = value };
        var error = Assert.Throws<ApiProblemException>(() => WebhookTarget.DeploymentBaseUrl(config));
        Assert.Equal(500, error.StatusCode);
    }

    [Fact]
    public void MatchingRevisionIsAccepted()
    {
        Guid revision = Guid.NewGuid();
        WebhookTarget.CheckRevision(revision, revision);
    }
}
