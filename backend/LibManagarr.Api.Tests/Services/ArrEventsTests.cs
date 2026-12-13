using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Tests.Services;

public sealed class ArrEventsTests
{
    private readonly FakeTimeProvider clock = new(DateTimeOffset.UtcNow);

    [Fact]
    public async Task BurstCoalescesWithoutLosingDifferentInstancesOrKinds()
    {
        ArrEvents events = new(clock);
        Parallel.For(0, 100, _ => events.Request(ArrApplicationKind.Sonarr, "a"));
        events.Request(ArrApplicationKind.Sonarr, "b");
        events.Request(ArrApplicationKind.Radarr, "a");
        clock.Advance(ArrEvents.QuietWindow);

        IReadOnlyList<ArrInstanceEvent> batch = await events.WaitForBatchAsync(default);

        Assert.Equal(3, batch.Count);
        Assert.Contains(new(ArrApplicationKind.Sonarr, "a"), batch);
        Assert.Contains(new(ArrApplicationKind.Sonarr, "b"), batch);
        Assert.Contains(new(ArrApplicationKind.Radarr, "a"), batch);
    }

    [Fact]
    public async Task ARecentEventExtendsOnlyItsOwnInstancesQuietWindow()
    {
        ArrEvents events = new(clock);
        events.Request(ArrApplicationKind.Sonarr, "a");
        events.Request(ArrApplicationKind.Radarr, "b");
        clock.Advance(TimeSpan.FromSeconds(14));
        events.Request(ArrApplicationKind.Radarr, "b");
        clock.Advance(TimeSpan.FromSeconds(1));

        Assert.Equal(new(ArrApplicationKind.Sonarr, "a"), Assert.Single(await events.WaitForBatchAsync(default)));
        clock.Advance(TimeSpan.FromSeconds(14));
        Assert.Equal(new(ArrApplicationKind.Radarr, "b"), Assert.Single(await events.WaitForBatchAsync(default)));
    }

    [Fact]
    public async Task ContinuousEventsCannotPostponeTheFirstPendingEventBeyondOneMinute()
    {
        ArrEvents events = new(clock);
        events.Request(ArrApplicationKind.Sonarr, "a");
        for (int count = 0; count < 5; count++)
        {
            clock.Advance(TimeSpan.FromSeconds(12));
            events.Request(ArrApplicationKind.Sonarr, "a");
        }

        Assert.Equal(new(ArrApplicationKind.Sonarr, "a"), Assert.Single(await events.WaitForBatchAsync(default)));
    }

    [Fact]
    public async Task ARequestAfterTakingABatchSurvivesForTheNextRun()
    {
        ArrEvents events = new(clock);
        events.Request(ArrApplicationKind.Sonarr, "a");
        clock.Advance(ArrEvents.QuietWindow);
        _ = await events.WaitForBatchAsync(default);
        events.Request(ArrApplicationKind.Sonarr, "a");
        clock.Advance(ArrEvents.QuietWindow);

        Assert.Equal(new(ArrApplicationKind.Sonarr, "a"), Assert.Single(await events.WaitForBatchAsync(default)));
        using CancellationTokenSource cancellation = new();
        Task<IReadOnlyList<ArrInstanceEvent>> waiting = events.WaitForBatchAsync(cancellation.Token);
        Assert.False(waiting.IsCompleted);
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => waiting);
    }

    [Fact]
    public async Task CancellationWhileDebouncingLeavesPendingWorkAvailable()
    {
        ArrEvents events = new(clock);
        events.Request(ArrApplicationKind.Sonarr, "a");
        using CancellationTokenSource cancellation = new();
        Task<IReadOnlyList<ArrInstanceEvent>> waiting = events.WaitForBatchAsync(cancellation.Token);
        Assert.False(waiting.IsCompleted);
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => waiting);

        clock.Advance(ArrEvents.QuietWindow);
        Assert.Equal(new(ArrApplicationKind.Sonarr, "a"), Assert.Single(await events.WaitForBatchAsync(default)));
    }

    [Fact]
    public async Task WaitingReaderWakesForANewRequest()
    {
        ArrEvents events = new(clock);
        using CancellationTokenSource deadline = new(TimeSpan.FromSeconds(5));
        Task<IReadOnlyList<ArrInstanceEvent>> waiting = events.WaitForBatchAsync(deadline.Token);
        Assert.False(waiting.IsCompleted);
        events.Request(ArrApplicationKind.Sonarr, "a");
        clock.Advance(ArrEvents.QuietWindow);
        events.Request(ArrApplicationKind.Radarr, "wake");

        Assert.Equal(new(ArrApplicationKind.Sonarr, "a"), Assert.Single(await waiting));
    }
}
