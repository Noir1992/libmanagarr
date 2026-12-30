using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Tests.Services;

public sealed class ActivityRegistryTests
{
    [Fact]
    public async Task OnlyOneReservationWinsAndWebhookRemainsQueued()
    {
        SymlinkChangeHub hub = new();
        ActivityRegistry registry = new(hub);
        const ArrApplicationKind kind = ArrApplicationKind.Radarr;
        var attempts = await Task.WhenAll(Enumerable.Range(0, 20).Select(_ =>
            Task.Run(() => registry.TryReserveSync(kind, "a"))));
        var winner = Assert.Single(attempts.OfType<ActivityRegistry.ActivityLease>());
        using var webhook = registry.EnqueueSync(kind, "a");
        Assert.Equal("queued", Assert.Single(registry.GetSnapshot()).State);
        winner.MarkRunning();
        Assert.Equal("running", Assert.Single(registry.GetSnapshot()).State);
        winner.Dispose();
        winner.Dispose();
        Assert.Equal("queued", Assert.Single(registry.GetSnapshot()).State);
        webhook.MarkRunning();
        Assert.Null(registry.TryReserveSync(kind, "a"));
        webhook.Dispose();
        Assert.Empty(registry.GetSnapshot());
        Assert.Equal(5, hub.Revision);
    }

    [Fact]
    public void FullBufferMergesOnlyChangedAreas()
    {
        SymlinkChangeHub hub = new();
        using var subscription = hub.Subscribe();
        Assert.True(subscription.Reader.TryRead(out var first));
        Assert.Contains("activities", first.Areas);
        ActivityRegistry registry = new(hub);
        using var task = registry.StartTask("arrDataSync");
        Assert.Equal("arrDataSync", Assert.Single(registry.GetSnapshot()).TaskKey);
        hub.Publish("queue");
        hub.Publish("activities");
        Assert.True(subscription.Reader.TryRead(out var merged));
        Assert.Equal(["activities", "queue"], merged.Areas);
        Assert.Equal(3, merged.Revision);
    }
}
