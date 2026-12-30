using System.Threading.Channels;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace LibManagarr.Api.Tests.Services;

public sealed class ArrEventSyncServiceTests
{
    [Fact]
    public async Task FailedInstanceDoesNotBlockOthersAndEventsDuringSyncTriggerAFollowUp()
    {
        FakeTimeProvider clock = new(DateTimeOffset.UtcNow);
        ArrEvents events = new(clock);
        SymlinkChangeHub changes = new();
        using SymlinkChangeHub.Subscription subscription = changes.Subscribe();
        _ = await subscription.Reader.ReadAsync();
        Channel<SyncInstanceRequest> calls = Channel.CreateUnbounded<SyncInstanceRequest>();
        TaskCompletionSource releaseFirst = new(TaskCreationOptions.RunContinuationsAsynchronously);
        int scopesDisposed = 0;
        int callCount = 0;
        ServiceCollection services = new();
        services.AddScoped<ISnapshotSyncService>(_ => new SyncStub(async (request, token) =>
        {
            calls.Writer.TryWrite(request);
            if (Interlocked.Increment(ref callCount) == 1)
            {
                await releaseFirst.Task.WaitAsync(token);
                throw new HttpRequestException("Instance unavailable.");
            }
            return new();
        }, () => Interlocked.Increment(ref scopesDisposed)));
        await using ServiceProvider provider = services.BuildServiceProvider();
        ActivityRegistry activities = new(changes);
        using ArrEventSyncService worker = new(events, provider.GetRequiredService<IServiceScopeFactory>(), changes, activities,
            NullLogger<ArrEventSyncService>.Instance);
        using CancellationTokenSource deadline = new(TimeSpan.FromSeconds(5));
        events.Request(ArrApplicationKind.Sonarr, "a");
        events.Request(ArrApplicationKind.Radarr, "b");
        clock.Advance(ArrEvents.QuietWindow);

        await worker.StartAsync(deadline.Token);
        try
        {
            Assert.Equal("a", (await calls.Reader.ReadAsync(deadline.Token)).InstanceId);
            Assert.True(activities.IsSyncing(ArrApplicationKind.Radarr, "b"));
            Assert.Null(activities.TryReserveSync(ArrApplicationKind.Radarr, "b"));
            events.Request(ArrApplicationKind.Sonarr, "a");
            clock.Advance(ArrEvents.QuietWindow);
            releaseFirst.SetResult();
            Assert.Equal("b", (await calls.Reader.ReadAsync(deadline.Token)).InstanceId);
            Assert.Equal("a", (await calls.Reader.ReadAsync(deadline.Token)).InstanceId);
            SymlinkChange change = await subscription.Reader.ReadAsync(deadline.Token);
            Assert.Contains("library", change.Areas);
        }
        finally { await worker.StopAsync(deadline.Token); }

        Assert.Empty(activities.GetSnapshot());
        Assert.Equal(3, callCount);
        Assert.Equal(3, scopesDisposed);
    }

    [Fact]
    public async Task ShutdownReleasesTheCurrentAndRemainingWebhookReservations()
    {
        FakeTimeProvider clock = new(DateTimeOffset.UtcNow);
        ArrEvents events = new(clock);
        SymlinkChangeHub changes = new();
        ActivityRegistry activities = new(changes);
        TaskCompletionSource started = new(TaskCreationOptions.RunContinuationsAsynchronously);
        ServiceCollection services = new();
        services.AddScoped<ISnapshotSyncService>(_ => new SyncStub(async (_, token) =>
        {
            started.SetResult();
            await Task.Delay(Timeout.Infinite, token);
            return new();
        }, () => { }));
        await using ServiceProvider provider = services.BuildServiceProvider();
        using ArrEventSyncService worker = new(events, provider.GetRequiredService<IServiceScopeFactory>(), changes,
            activities, NullLogger<ArrEventSyncService>.Instance);
        events.Request(ArrApplicationKind.Sonarr, "first");
        events.Request(ArrApplicationKind.Radarr, "second");
        clock.Advance(ArrEvents.QuietWindow);
        using CancellationTokenSource deadline = new(TimeSpan.FromSeconds(5));
        await worker.StartAsync(deadline.Token);
        await started.Task.WaitAsync(deadline.Token);
        Assert.Equal(2, activities.GetSnapshot().Count);
        await worker.StopAsync(deadline.Token);
        Assert.Empty(activities.GetSnapshot());
    }

    private sealed class SyncStub(Func<SyncInstanceRequest, CancellationToken, Task<SyncInstanceResult>> run, Action dispose)
        : ISnapshotSyncService, IDisposable
    {
        public Task<SyncInstanceResult> SyncAsync(SyncInstanceRequest request, CancellationToken cancellationToken) => run(request, cancellationToken);
        public Task<SyncInstanceResult> SyncSonarrSeriesAsync(string instanceId, int seriesId, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
        public void Dispose() => dispose();
    }
}
