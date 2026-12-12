using System.Text.Json;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using LibManagarr.Api.Services.Backup;
using Microsoft.Data.Sqlite;

namespace LibManagarr.Api.Tests.Services;

public sealed class ArrDownloadServiceTests : IDisposable
{
    private readonly TestStorageEnvironment environment = new();
    private readonly FakeTimeProvider clock = new(DateTimeOffset.Parse("2026-12-11T12:00:00Z"));
    private readonly SettingsStub settings = new();
    private readonly SymlinkChangeHub changes = new();

    public ArrDownloadServiceTests()
    {
        settings.Value.SonarrInstances.Add(new() { Id = "instance", Name = "Sonarr" });
        settings.Value.RadarrInstances.Add(new() { Id = "instance", Name = "Radarr" });
        Snapshot(false, 1);
    }

    private ArrDownloadService Service() => new(new SqliteDownloadStore(new(environment, null), new(clock)), settings, changes, clock);

    [Fact]
    public async Task BackupCapturesObservationsAndWriterWaitsUntilCaptureCompletes()
    {
        StoragePaths paths = new(environment, null);
        BackupOperationCoordinator coordinator = new(clock);
        SqliteDownloadStore store = new(paths, coordinator);
        await store.UpdateAsync(ArrApplicationKind.Radarr, "instance", rows =>
        {
            rows.Add(new() { Key = "one", MediaId = 1, ObservedAt = clock.GetUtcNow(), State = "loading" });
            return true;
        }, clock.GetUtcNow(), default);
        using IOperationLease pause = await coordinator.PauseWritersAsync(TimeSpan.FromSeconds(5), false, default);
        Task<bool> waiting = store.UpdateAsync(ArrApplicationKind.Radarr, "instance", rows =>
        { rows[0].State = "completed"; return true; }, clock.GetUtcNow(), default);
        Assert.False(waiting.IsCompleted);
        StoragePaths restored = new(environment, Path.Combine(environment.ContentRootPath, "restored"));
        Directory.CreateDirectory(restored.ConfigDirectory);
        using (SqliteConnection source = new(new SqliteConnectionStringBuilder { DataSource = paths.DatabasePath }.ToString()))
        using (SqliteConnection target = new(new SqliteConnectionStringBuilder { DataSource = restored.DatabasePath }.ToString()))
        {
            source.Open(); target.Open(); source.BackupDatabase(target);
        }
        pause.Dispose();
        await waiting;
        SqliteDownloadStore reloaded = new(restored, coordinator);
        Assert.Equal("loading", await reloaded.UpdateAsync(ArrApplicationKind.Radarr, "instance", rows => Assert.Single(rows).State,
            clock.GetUtcNow(), default));
        Assert.Equal("completed", await store.UpdateAsync(ArrApplicationKind.Radarr, "instance", rows => Assert.Single(rows).State,
            clock.GetUtcNow(), default));
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task CorrelatedActivitySurvivesReopeningAndDuplicateOrLateGrabsDoNotReopenCompletion(ArrApplicationKind kind)
    {
        await Send(kind, "Grab", "job");
        Assert.Equal("loading", (await Status(kind))!.State);
        await Send(kind, "Download", "job", 2);
        DownloadActivity completed = (await Status(kind))!;
        Assert.Equal("completed", completed.State);
        Assert.True(completed.Correlated);
        clock.Advance(TimeSpan.FromHours(2));
        await Send(kind, "Grab", "job");
        await Send(kind, "Download", "job", 2);
        Assert.Equal(completed, await Status(kind));
    }

    [Fact]
    public async Task ExistingFileNeverClosesUpgradeAndOnlyFreshChangedFileCanReconcileIt()
    {
        Snapshot(true, 1);
        await Send(ArrApplicationKind.Radarr, "Grab", null);
        Snapshot(true, 1);
        Assert.Equal("loading", (await Status(ArrApplicationKind.Radarr))!.State);
        clock.Advance(TimeSpan.FromMinutes(1));
        Snapshot(true, 2);
        Assert.Equal("upgraded", (await Status(ArrApplicationKind.Radarr))!.State);
    }

    [Fact]
    public async Task StaleSnapshotDoesNotCloseGrabEvenWhenItsFileDiffers()
    {
        await Send(ArrApplicationKind.Radarr, "Grab", "a");
        settings.Value.RadarrSnapshots[0] = new() { InstanceId = "instance", SyncedAt = clock.GetUtcNow().AddHours(-1),
            Movies = [new() { MovieId = 1, HasFile = true, File = new() { Id = 20 } }] };
        Assert.Equal("loading", (await Status(ArrApplicationKind.Radarr))!.State);
    }

    [Fact]
    public async Task ParallelEpisodeAndDownloadAttemptsRemainActiveAfterOneCompletion()
    {
        await Send(ArrApplicationKind.Sonarr, "Grab", "pack", episodes: [10, 11]);
        await Send(ArrApplicationKind.Sonarr, "Download", "pack", 1, episodes: [10]);
        Assert.Equal("loading", (await Status(ArrApplicationKind.Sonarr))!.State);
        await Send(ArrApplicationKind.Sonarr, "Download", "pack", 2, episodes: [11]);
        Assert.Equal("completed", (await Status(ArrApplicationKind.Sonarr))!.State);
        await Send(ArrApplicationKind.Sonarr, "Grab", "new");
        await Send(ArrApplicationKind.Sonarr, "Download", "pack", 3, episodes: [10]);
        Assert.Equal("loading", (await Status(ArrApplicationKind.Sonarr))!.State);
    }

    [Fact]
    public async Task LateOlderImportCannotCloseAnotherAttemptThroughSnapshotReconciliation()
    {
        await Send(ArrApplicationKind.Radarr, "Grab", "old");
        await Send(ArrApplicationKind.Radarr, "Grab", "new");
        await Send(ArrApplicationKind.Radarr, "Download", "old", 5);
        clock.Advance(TimeSpan.FromMinutes(1));
        Snapshot(true, 5);
        Assert.Equal("loading", (await Status(ArrApplicationKind.Radarr))!.State);
    }

    [Fact]
    public async Task UncorrelatedCompletionDoesNotGuessWhichGrabToCloseButFreshSnapshotCanProveAFileChange()
    {
        await Send(ArrApplicationKind.Radarr, "Grab", null);
        await Send(ArrApplicationKind.Radarr, "Download", null, 2);
        Assert.Equal("loading", (await Status(ArrApplicationKind.Radarr))!.State);
        clock.Advance(TimeSpan.FromSeconds(1));
        Snapshot(true, 2);
        Assert.Equal("completed", (await Status(ArrApplicationKind.Radarr))!.State);
        Assert.False((await Status(ArrApplicationKind.Radarr))!.Correlated);
    }

    [Fact]
    public async Task UnknownMediaAreHiddenAndPendingActivityBecomesUnknownAfter24HoursWithoutRefreshByDuplicates()
    {
        await Send(ArrApplicationKind.Radarr, "Grab", "job");
        clock.Advance(TimeSpan.FromHours(24));
        await Send(ArrApplicationKind.Radarr, "Grab", "job");
        Assert.Equal("stale", (await Status(ArrApplicationKind.Radarr))!.State);
        settings.Value.RadarrSnapshots.Clear();
        Assert.Null(await Status(ArrApplicationKind.Radarr));
        clock.Advance(TimeSpan.FromDays(31));
        Snapshot(false, 1);
        Assert.Null(await Status(ArrApplicationKind.Radarr));
    }

    [Fact]
    public async Task ImportCompleteDoesNotDowngradeAnUpgradeAndOldFileDeletionDoesNotCancelReplacement()
    {
        await Send(ArrApplicationKind.Sonarr, "Download", "old", 1);
        await Send(ArrApplicationKind.Sonarr, "Grab", "replacement");
        await Send(ArrApplicationKind.Sonarr, "EpisodeFileDelete", null, 1);
        Assert.Equal("loading", (await Status(ArrApplicationKind.Sonarr))!.State);
        await Send(ArrApplicationKind.Sonarr, "Download", "replacement", 2, true);
        clock.Advance(TimeSpan.FromSeconds(1));
        await Send(ArrApplicationKind.Sonarr, "Download", "replacement", 2);
        Assert.Equal("upgraded", (await Status(ArrApplicationKind.Sonarr))!.State);
    }

    [Fact]
    public async Task UncorrelatedImportCompleteDoesNotDowngradeAnUpgradeForTheSameFile()
    {
        await Send(ArrApplicationKind.Sonarr, "Download", null, 2, true);
        clock.Advance(TimeSpan.FromSeconds(1));
        await Send(ArrApplicationKind.Sonarr, "Download", null, 2);
        Assert.Equal("upgraded", (await Status(ArrApplicationKind.Sonarr))!.State);
    }

    [Fact]
    public async Task DeletingImportedFileHidesItsObservationAndRedeliveryDoesNotResurrectIt()
    {
        await Send(ArrApplicationKind.Radarr, "Download", "job", 2);
        await Send(ArrApplicationKind.Radarr, "MovieFileDelete", null, 2);
        Assert.Null(await Status(ArrApplicationKind.Radarr));
        await Send(ArrApplicationKind.Radarr, "Download", "job", 2);
        Assert.Null(await Status(ArrApplicationKind.Radarr));
    }

    [Fact]
    public async Task InstancesAndKindsAreIsolatedAndRemovedInstanceDataCanBeCleared()
    {
        await Send(ArrApplicationKind.Radarr, "Grab", "job");
        Assert.Null(await Status(ArrApplicationKind.Sonarr));
        settings.Value.RadarrInstances.Add(new() { Id = "other" });
        Assert.Empty(await Service().GetAsync(ArrApplicationKind.Radarr, "other", settings.Value, default));
        await Service().ClearAsync(ArrApplicationKind.Radarr, "instance", default);
        Assert.Null(await Status(ArrApplicationKind.Radarr));
    }

    [Fact]
    public async Task ObservationsPublishImmediatelyWithoutWaitingForSnapshotSyncAndDuplicatesStayQuiet()
    {
        using var subscription = changes.Subscribe();
        Assert.True(subscription.Reader.TryRead(out _));
        await Send(ArrApplicationKind.Radarr, "Grab", "job");
        Assert.True(subscription.Reader.TryRead(out var change));
        Assert.Equal(["downloads"], change.Areas);
        await Send(ArrApplicationKind.Radarr, "Grab", "job");
        Assert.False(subscription.Reader.TryRead(out _));
    }

    [Fact]
    public async Task ChangedFileWithSeveralPendingAttemptsCannotProveWhichOneCompleted()
    {
        await Send(ArrApplicationKind.Radarr, "Grab", "first");
        clock.Advance(TimeSpan.FromSeconds(1));
        await Send(ArrApplicationKind.Radarr, "Grab", "second");
        clock.Advance(TimeSpan.FromSeconds(1));
        Snapshot(true, 3);
        Assert.Equal("loading", (await Status(ArrApplicationKind.Radarr))!.State);
    }

    [Fact]
    public async Task LateCompletionOfOldAttemptDoesNotReplaceNewerCompletedAttempt()
    {
        await Send(ArrApplicationKind.Radarr, "Grab", "first");
        clock.Advance(TimeSpan.FromSeconds(1));
        await Send(ArrApplicationKind.Radarr, "Grab", "second");
        await Send(ArrApplicationKind.Radarr, "Download", "second", 3, true);
        clock.Advance(TimeSpan.FromSeconds(1));
        await Send(ArrApplicationKind.Radarr, "Download", "first", 2, false);
        Assert.Equal("upgraded", (await Status(ArrApplicationKind.Radarr))!.State);
    }

    [Fact]
    public async Task LateGrabCannotUndoManualInterventionForTheSameDownload()
    {
        await Send(ArrApplicationKind.Radarr, "ManualInteractionRequired", "job");
        await Send(ArrApplicationKind.Radarr, "Grab", "job");
        Assert.Equal("manualIntervention", (await Status(ArrApplicationKind.Radarr))!.State);
    }

    [Fact]
    public async Task ConcurrentIndependentDownloadsAreNotLost()
    {
        await Task.WhenAll(Enumerable.Range(1, 12).Select(index => Send(ArrApplicationKind.Sonarr, "Grab", "job" + index)));
        await Task.WhenAll(Enumerable.Range(1, 11).Select(index => Send(ArrApplicationKind.Sonarr, "Download", "job" + index, index)));
        Assert.Equal("loading", (await Status(ArrApplicationKind.Sonarr))!.State);
    }

    private async Task<DownloadActivity?> Status(ArrApplicationKind kind) =>
        (await Service().GetAsync(kind, "instance", settings.Value, default)).GetValueOrDefault(1);

    [Fact]
    public async Task ConfirmedQueuePresenceKeepsLongRunningDownloadsFresh()
    {
        const ArrApplicationKind kind = ArrApplicationKind.Radarr;
        await Send(kind, "Grab", "job");
        var keys = await Service().GetActiveKeysAsync(kind, "instance", default);
        clock.Advance(TimeSpan.FromHours(25));
        Assert.Equal("stale", (await Status(kind))!.State);
        await Service().ReconcileQueueAsync(kind, settings.Value.RadarrInstances[0], keys, new Dictionary<string, ArrQueueDetails>(StringComparer.OrdinalIgnoreCase) { ["JOB"] = new() }, default);
        var confirmed = await Status(kind);
        Assert.Equal("loading", confirmed!.State);
        Assert.Equal(clock.GetUtcNow(), confirmed.ObservedAt);
    }

    [Fact]
    public async Task EpisodeProjectionKeepsParallelEpisodeStatesSeparate()
    {
        await Send(ArrApplicationKind.Sonarr, "Grab", "pack", episodes: [10, 11]);
        await Send(ArrApplicationKind.Sonarr, "Download", "pack", 2, episodes: [10]);
        var episodes = await Service().GetEpisodesAsync("instance", settings.Value, default);
        Assert.Equal("completed", episodes[(1, 10)].State);
        Assert.Equal("loading", episodes[(1, 11)].State);
        Assert.Equal("loading", (await Status(ArrApplicationKind.Sonarr))!.State);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task MissingQueueEntryClearsOnlyAfterRepeatedAbsenceAndDoesNotClaimCompletion(ArrApplicationKind kind)
    {
        await Send(kind, "Download", "previous", 1);
        clock.Advance(TimeSpan.FromSeconds(1));
        await Send(kind, "Grab", "job");
        ArrInstanceSettings instance = (kind == ArrApplicationKind.Sonarr ? settings.Value.SonarrInstances : settings.Value.RadarrInstances)[0];
        var keys = await Service().GetActiveKeysAsync(kind, "instance", default);
        using SymlinkChangeHub.Subscription subscription = changes.Subscribe();
        _ = await subscription.Reader.ReadAsync();
        await Service().ReconcileQueueAsync(kind, instance, keys, new Dictionary<string, ArrQueueDetails>(), default);
        Assert.Equal("loading", (await Status(kind))!.State);
        clock.Advance(TimeSpan.FromSeconds(60));
        await Service().ReconcileQueueAsync(kind, instance, keys, new Dictionary<string, ArrQueueDetails>(), default);
        Assert.Equal("loading", (await Status(kind))!.State);
        clock.Advance(TimeSpan.FromSeconds(30));
        await Service().ReconcileQueueAsync(kind, instance, keys, new Dictionary<string, ArrQueueDetails>(), default);
        Assert.Null(await Status(kind));
        Assert.Empty(await Service().GetActiveKeysAsync(kind, "instance", default));
        using CancellationTokenSource deadline = new(TimeSpan.FromSeconds(5));
        Assert.Contains("downloads", (await subscription.Reader.ReadAsync(deadline.Token)).Areas);
        await Send(kind, "Grab", "job");
        Assert.Null(await Status(kind));
        // A delayed real import remains authoritative after a queue disappearance.
        await Send(kind, "Download", "job", 2);
        Assert.Equal("completed", (await Status(kind))!.State);
    }

    [Fact]
    public async Task QueueReappearanceResetsAbsenceAndOldSnapshotCannotCancelANewDownload()
    {
        const ArrApplicationKind kind = ArrApplicationKind.Radarr;
        await Send(kind, "Grab", "old");
        var keys = await Service().GetActiveKeysAsync(kind, "instance", default);
        var instance = settings.Value.RadarrInstances[0];
        clock.Advance(TimeSpan.FromMinutes(2));
        await Service().ReconcileQueueAsync(kind, instance, keys, new Dictionary<string, ArrQueueDetails>(), default);
        clock.Advance(TimeSpan.FromSeconds(30));
        await Service().ReconcileQueueAsync(kind, instance, keys, new Dictionary<string, ArrQueueDetails>(StringComparer.OrdinalIgnoreCase) { ["OLD"] = new() }, default);
        await Send(kind, "Grab", "new");
        clock.Advance(TimeSpan.FromSeconds(30));
        await Service().ReconcileQueueAsync(kind, instance, keys, new Dictionary<string, ArrQueueDetails>(), default);
        Assert.Equal(2, (await Service().GetActiveKeysAsync(kind, "instance", default)).Count);
        clock.Advance(TimeSpan.FromSeconds(30));
        await Service().ReconcileQueueAsync(kind, instance, keys, new Dictionary<string, ArrQueueDetails>(), default);
        Assert.Single(await Service().GetActiveKeysAsync(kind, "instance", default));
        Assert.Equal("loading", (await Status(kind))!.State);
    }

    [Fact]
    public async Task QueueResponseCannotEraseAnImportOrApplyAfterInstanceReconfiguration()
    {
        const ArrApplicationKind kind = ArrApplicationKind.Radarr;
        await Send(kind, "Grab", "job");
        var keys = await Service().GetActiveKeysAsync(kind, "instance", default);
        ArrInstanceSettings oldInstance = new() { Id = "instance", BaseUrl = "http://old", ApiKey = "old" };
        clock.Advance(TimeSpan.FromMinutes(2));
        await Service().ReconcileQueueAsync(kind, oldInstance, keys, new Dictionary<string, ArrQueueDetails>(), default);
        clock.Advance(TimeSpan.FromSeconds(30));
        await Service().ReconcileQueueAsync(kind, oldInstance, keys, new Dictionary<string, ArrQueueDetails>(), default);
        Assert.Equal("loading", (await Status(kind))!.State);
        await Send(kind, "Download", "job", 2);
        await Service().ReconcileQueueAsync(kind, settings.Value.RadarrInstances[0], keys, new Dictionary<string, ArrQueueDetails>(), default);
        Assert.Equal("completed", (await Status(kind))!.State);
    }

    [Fact]
    public async Task SeriesShowsDownloadingWhileAnyEpisodeDownloadsAndQueuedWhenOnlyWaitingEpisodesRemain()
    {
        const ArrApplicationKind kind = ArrApplicationKind.Sonarr;
        await Send(kind, "Grab", "active", episodes: [10]);
        clock.Advance(TimeSpan.FromSeconds(1));
        await Send(kind, "Grab", "waiting", episodes: [11]);
        var keys = await Service().GetActiveKeysAsync(kind, "instance", default);
        await Service().ReconcileQueueAsync(kind, settings.Value.SonarrInstances[0], keys,
            new Dictionary<string, ArrQueueDetails>(StringComparer.OrdinalIgnoreCase) { ["active"] = new("downloading"), ["waiting"] = new("queued") }, default);
        var episodes = await Service().GetEpisodesAsync("instance", settings.Value, default);
        Assert.Equal("loading", episodes[(1, 10)].State);
        Assert.Equal("queued", episodes[(1, 11)].State);
        Assert.Equal("loading", (await Status(kind))!.State);
        await Send(kind, "Download", "active", 2, episodes: [10]);
        Assert.Equal("queued", (await Status(kind))!.State);
        // Waiting observations survive reopening and become stale just like active transfers.
        clock.Advance(TimeSpan.FromHours(24));
        Assert.Equal("stale", (await Status(kind))!.State);
    }

    [Fact]
    public async Task QueueTooltipChangesPublishWithoutStateChangesAndImportClearsOldReasons()
    {
        const ArrApplicationKind kind = ArrApplicationKind.Radarr;
        await Send(kind, "Grab", "job");
        var keys = await Service().GetActiveKeysAsync(kind, "instance", default);
        var instance = settings.Value.RadarrInstances[0];
        Dictionary<string, ArrQueueDetails> queue = new(StringComparer.OrdinalIgnoreCase)
        { ["JOB"] = new("paused", ["Paused by user"]) };
        await Service().ReconcileQueueAsync(kind, instance, keys, queue, default);
        Assert.Equal("paused", (await Status(kind))!.Queue!.Status);
        using var subscription = changes.Subscribe();
        Assert.True(subscription.Reader.TryRead(out _));
        queue["JOB"] = new("paused", ["Download client paused"]);
        await Service().ReconcileQueueAsync(kind, instance, keys, queue, default);
        Assert.True(subscription.Reader.TryRead(out _));
        Assert.Equal(["Download client paused"], (await Status(kind))!.Queue!.Messages ?? []);
        queue["JOB"] = new("downloading");
        await Service().ReconcileQueueAsync(kind, instance, keys, queue, default);
        Assert.Null((await Status(kind))!.Queue!.Messages);
        await Send(kind, "Download", "job", 2);
        Assert.Null((await Status(kind))!.Queue);
    }

    [Fact]
    public async Task ManualInteractionWebhookRetainsItsReasonImmediately()
    {
        await Service().ObserveAsync(ArrApplicationKind.Radarr, "instance", JsonSerializer.SerializeToElement(new
        {
            eventType = "ManualInteractionRequired", movie = new { id = 1 }, downloadId = "job",
            downloadStatusMessages = new[] { new { title = "Import blocked", messages = new[] { "No matching file" } } }
        }), default);
        var activity = await Status(ArrApplicationKind.Radarr);
        Assert.Equal("manualIntervention", activity!.State);
        Assert.Equal(["Import blocked", "No matching file"], activity.Queue!.Messages ?? []);
    }

    private async Task Send(ArrApplicationKind kind, string type, string? job, int? file = null, bool? upgrade = null, int[]? episodes = null)
    {
        bool sonarr = kind == ArrApplicationKind.Sonarr;
        Dictionary<string, object?> body = new()
        {
            ["eventType"] = type, [sonarr ? "series" : "movie"] = new { id = 1 }, ["downloadId"] = job,
            ["episodes"] = (episodes ?? [10]).Select(id => new { id }).ToArray(), ["isUpgrade"] = upgrade
        };
        if (file.HasValue) body[sonarr ? "episodeFile" : "movieFile"] = new { id = file.Value };
        using JsonDocument document = JsonDocument.Parse(JsonSerializer.Serialize(body));
        await Service().ObserveAsync(kind, "instance", document.RootElement, default);
    }

    private void Snapshot(bool hasFile, int fileId)
    {
        settings.Value.RadarrSnapshots = [new() { InstanceId = "instance", SyncedAt = clock.GetUtcNow(),
            Movies = [new() { MovieId = 1, HasFile = hasFile, File = new() { Id = fileId } }] }];
        settings.Value.SonarrSnapshots = [new() { InstanceId = "instance", SyncedAt = clock.GetUtcNow(),
            Series = [new() { SeriesId = 1, Seasons = [new() { SeasonNumber = 1,
                Episodes = [new() { EpisodeId = 10, HasFile = hasFile, File = new() { Id = fileId } },
                    new() { EpisodeId = 11, HasFile = false }] }] }] }];
    }

    public void Dispose() { SqliteConnection.ClearAllPools(); environment.Dispose(); }

    private sealed class SettingsStub : ISettingsService
    {
        public AppSettings Value { get; set; } = new();
        public Task<AppSettings> GetAsync(CancellationToken cancellationToken) => Task.FromResult(Value);
        public Task<AppSettings> SaveAsync(AppSettings value, CancellationToken cancellationToken) { Value = value; return Task.FromResult(value); }
    }
}
