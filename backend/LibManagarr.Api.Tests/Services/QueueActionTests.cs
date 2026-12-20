using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;

namespace LibManagarr.Api.Tests.Services;

[Collection("auth-host")]
public sealed class QueueActionTests
{
    private const ArrApplicationKind Sonarr = ArrApplicationKind.Sonarr;
    private const ArrApplicationKind Radarr = ArrApplicationKind.Radarr;

    [Theory]
    [InlineData(Radarr)]
    [InlineData(Sonarr)]
    public async Task GrabsOnlyTheDelayedQueueIdOnceAndRefreshesTheInstance(ArrApplicationKind kind)
    {
        using var test = new Scenario();
        test.Arr.Pending = true;
        await test.Setup(kind);
        QueueGrab grab = new(kind, test.Id, 2, "Release", test.ConnectionId);
        await test.Actions.GrabAsync(grab, default);
        Assert.Equal(new ArrInstanceEvent(kind, test.Id), Assert.Single(test.Signals.Take()));
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab, default));
        Assert.Equal("/api/v3/queue/grab/2", Assert.Single(test.Arr.Writes));
    }

    [Fact]
    public async Task BlocksAlreadyStartedOrReassignedGrabs()
    {
        using var test = new Scenario();
        test.Arr.Pending = true;
        await test.Setup(Sonarr);
        QueueGrab grab = new(Sonarr, test.Id, 2, "Release", test.ConnectionId);
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab with { QueueId = 3 }, default));
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab with { ReleaseTitle = "Old" }, default));
        test.Arr.Pending = false;
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab, default));
        Assert.Empty(test.Arr.Writes);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task LostGrabResponseChecksForTheMatchingDownloadWithoutResubmitting(bool started)
    {
        using var test = new Scenario();
        test.Arr.Pending = true;
        test.Arr.LoseResponse = true;
        test.Arr.StartOnGrab = started;
        await test.Setup(Sonarr);
        QueueGrab grab = new(Sonarr, test.Id, 2, "Release", test.ConnectionId);

        if (started) await test.Actions.GrabAsync(grab, default);
        else
        {
            var error = await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab, default));
            Assert.Equal("grabFailed", error.Message);
        }
        Assert.Equal(3, test.Arr.QueueReads);
        Assert.Equal("/api/v3/queue/grab/2", Assert.Single(test.Arr.Writes));
        Assert.Equal(new ArrInstanceEvent(Sonarr, test.Id), Assert.Single(test.Signals.Take()));
    }

    [Fact]
    public async Task RejectsAnIdenticalRowOnAReplacementConnection()
    {
        using var test = new Scenario();
        test.Arr.Pending = true;
        await test.Setup(Sonarr);
        QueueGrab grab = new(Sonarr, test.Id, 2, "Release", test.ConnectionId);
        await test.Refresh();
        Assert.Equal(grab.ConnectionId, test.ConnectionId);
        await test.Refresh("http://replacement.invalid");
        Assert.NotEqual(grab.ConnectionId, test.ConnectionId);
        var error = await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab, default));
        Assert.Equal("changed", error.Message);
        Assert.Empty(test.Arr.Writes);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task LostResponseDoesNotClaimAnExistingDownloadButAcceptsAChangedQueueId(bool existing)
    {
        using var test = new Scenario();
        test.Arr.Pending = test.Arr.StartOnGrab = test.Arr.LoseResponse = true;
        test.Arr.ExistingDownload = existing;
        test.Arr.DifferentQueueId = !existing;
        await test.Setup(Sonarr);
        QueueGrab grab = new(Sonarr, test.Id, 2, "Release", test.ConnectionId);
        if (existing)
        {
            var error = await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab, default));
            Assert.Equal("grabFailed", error.Message);
        }
        else await test.Actions.GrabAsync(grab, default);
        Assert.Single(test.Arr.Writes);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task UncertainGrabStaysBlockedUntilThePendingReleaseLeavesTheQueue(bool failRecovery)
    {
        using var test = new Scenario();
        test.Arr.Pending = test.Arr.LoseResponse = true;
        test.Arr.FailRecovery = failRecovery;
        await test.Setup(Sonarr);
        QueueGrab grab = new(Sonarr, test.Id, 2, "Release", test.ConnectionId);
        if (failRecovery) await Assert.ThrowsAsync<HttpRequestException>(() => test.Actions.GrabAsync(grab, default));
        else await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab, default));
        await test.Refresh();
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.GrabAsync(grab, default));
        Assert.Single(test.Arr.Writes);
        test.Arr.Pending = test.Arr.LoseResponse = false;
        await test.Refresh();
        test.Arr.Pending = true;
        await test.Refresh();
        await test.Actions.GrabAsync(grab, default);
        Assert.Equal(2, test.Arr.Writes.Count);
    }

    [Fact]
    public async Task GrabInvalidatesAnEarlierRemovalPreviewOfTheWaitingRelease()
    {
        using var test = new Scenario();
        test.Arr.Pending = true;
        await test.Setup(Radarr);
        var draft = await test.Preview("cancel", 2);
        await test.Actions.GrabAsync(new(Radarr, test.Id, 2, "Release", test.ConnectionId), default);
        var error = await Assert.ThrowsAsync<QueueActionException>(() =>
            test.Actions.ConfirmAsync(draft.Token!.Value, new(), default));
        Assert.Equal("changed", error.Message);
        Assert.Equal("/api/v3/queue/grab/2", Assert.Single(test.Arr.Writes));
    }

    [Fact]
    public async Task InvalidAssignmentsAndDuplicateFileIdsNeverReachManualImport()
    {
        using var test = new Scenario();
        await test.Setup(Sonarr);
        var draft = await test.Preview("import", 1);
        var edit = new ImportEdit(Assert.Single(draft.Files).Edit.FileId, 8, [11], 4, [2]);
        ImportEdit[][] invalid =
        [
            [], [edit, edit], [edit with { MediaId = 999 }], [edit with { QualityId = 999 }],
            [edit with { LanguageIds = [] }], [edit with { LanguageIds = [999] }],
            [edit with { EpisodeIds = [] }], [edit with { EpisodeIds = [11, 999] }],
            [edit with { EpisodeIds = [11, 11] }]
        ];
        foreach (var edits in invalid)
        {
            var error = await Assert.ThrowsAsync<QueueActionException>(() =>
                test.Actions.RecheckAsync(draft.Token!.Value, edits, default));
            Assert.Equal("invalid", error.Message);
        }
        Assert.Empty(test.Arr.Writes);
    }

    [Theory]
    [InlineData(Radarr)]
    [InlineData(Sonarr)]
    public async Task ShowsPerFileSizeAndScoreAndRefreshesTheScoreAfterReview(ArrApplicationKind kind)
    {
        using var test = new Scenario();
        await test.Setup(kind);
        var draft = await test.Preview("import", 1);
        var file = Assert.Single(draft.Files);
        Assert.Equal(5368709120L, file.Size);
        Assert.Equal(-10, file.CustomFormatScore);
        Assert.Equal("part.mkv", file.Name);
        Assert.DoesNotContain("/private", JsonSerializer.Serialize(draft));

        var edit = new ImportEdit(file.Edit.FileId, 8, kind == Sonarr ? [11, 12] : [], 4, [2]);
        var reviewed = Assert.Single((await test.Actions.RecheckAsync(draft.Token!.Value, [edit], default)).Files);
        Assert.Equal(file.Size, reviewed.Size);
        Assert.Equal(0, reviewed.CustomFormatScore);
    }

    [Fact]
    public async Task RecheckingReplacesTheTokenAndAnOldTokenCannotSubmitAnImport()
    {
        using var test = new Scenario();
        await test.Setup(Radarr);
        var draft = await test.Preview("import", 1);
        var edit = new ImportEdit(Assert.Single(draft.Files).Edit.FileId, 8, [], 4, [2]);
        var updated = await test.Actions.RecheckAsync(draft.Token!.Value, [edit], default);
        Assert.NotEqual(draft.Token, updated.Token);
        var error = await Assert.ThrowsAsync<QueueActionException>(() =>
            test.Actions.ConfirmAsync(draft.Token.Value, new(ImportMode: "auto"), default));
        Assert.Equal("changed", error.Message);
        Assert.Equal("/api/v3/manualimport", Assert.Single(test.Arr.Writes));
        Assert.Null(test.Arr.Command);
    }

    [Theory]
    [InlineData(null, "Original")]
    [InlineData("", "")]
    [InlineData("  Updated  ", "Updated")]
    public async Task OnlyExplicitEditsChangeTheProposedReleaseGroup(string? value, string expected)
    {
        using var test = new Scenario();
        await test.Setup(Radarr);
        var draft = await test.Preview("import", 1);
        var edit = new ImportEdit(Assert.Single(draft.Files).Edit.FileId, 8, [], 4, [2], value);
        var reviewed = await test.Actions.RecheckAsync(draft.Token!.Value, [edit], default);
        Assert.Equal(expected, Assert.Single(reviewed.Files).Edit.ReleaseGroup);
    }

    [Fact]
    public async Task ImportOffersEpisodesInSeasonAndEpisodeOrder()
    {
        using var test = new Scenario();
        await test.Setup(Sonarr);
        var preview = await test.Preview("import", [1]);
        var episodes = await test.Actions.EpisodesAsync(preview.Token!.Value, 8, default);
        Assert.Equal([11, 12, 21], episodes.Select(e => e.Id));
    }

    [Fact]
    public async Task SingleAndBulkShowAllEpisodesAndRemoveOnlyOnce()
    {
        using var test = new Scenario();
        await test.Setup(Sonarr);
        var one = await test.Preview("cancel", 1);
        Assert.Equal([1], one.Selected);
        Assert.Equal("part.mkv", Assert.Single(one.FileNames!));
        Assert.DoesNotContain("/private", JsonSerializer.Serialize(one));
        Assert.Equal([1, 2, 3], one.Rows.Select(r => r.EpisodeNumber));
        Assert.Empty(test.Arr.Writes);
        var all = await test.Preview("cancel", 1, 2, 3);
        var outcome = await test.Actions.ConfirmAsync(all.Token!.Value, new(), default);
        Assert.Equal([1, 2, 3], outcome.Succeeded);
        Assert.Equal("/api/v3/queue/1?removeFromClient=true&blocklist=false&skipRedownload=true", Assert.Single(test.Arr.Writes));
        Assert.Single(test.Signals.Take());
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.ConfirmAsync(all.Token.Value, new(), default));
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.ConfirmAsync(one.Token!.Value, new(), default));
        Assert.Single(test.Arr.Writes);
    }

    [Theory]
    [InlineData(true, true, "blocklist=true&skipRedownload=false")]
    [InlineData(false, true, "blocklist=false&skipRedownload=true")]
    public async Task RemoveCanKeepDownloadInClient(bool blocklist, bool search, string options)
    {
        using var test = new Scenario();
        await test.Setup(Radarr);
        var preview = await test.Preview("cancel", 1);
        await test.Actions.ConfirmAsync(preview.Token!.Value, new(blocklist, search, RemoveFromClient: false), default);
        Assert.Equal("/api/v3/queue/1?removeFromClient=false&" + options, Assert.Single(test.Arr.Writes));
    }

    [Fact]
    public async Task ChangedRemovalFilesRequireANewPreview()
    {
        using var test = new Scenario();
        await test.Setup(Sonarr);
        var preview = await test.Preview("cancel", 1);
        test.Arr.FilePath = "/folder/different.mkv";
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.ConfirmAsync(preview.Token!.Value, new(), default));
        Assert.Empty(test.Arr.Writes);
    }

    [Fact]
    public async Task PendingReleasesStaySeparateAndAmbiguousRowsAreBlocked()
    {
        using var test = new Scenario();
        test.Arr.Pending = true;
        await test.Setup(Radarr);
        var preview = await test.Actions.PreviewAsync(new(Radarr, test.Id, [1, 2, 3], "cancel"), default);
        Assert.Equal(3, preview.Groups.Length);
        Assert.Equal("ambiguous", preview.Groups.Single(g => g.Selected.Contains(3)).Error);
        foreach (var group in preview.Groups.Where(g => g.Pending))
            await test.Actions.ConfirmAsync(group.Token!.Value, new(true, false), default);
        Assert.Equal(2, test.Arr.Writes.Count);
        Assert.Contains("/api/v3/queue/1?removeFromClient=false&blocklist=true&skipRedownload=true", test.Arr.Writes);
        Assert.Contains("/api/v3/queue/2?removeFromClient=false&blocklist=true&skipRedownload=true", test.Arr.Writes);
        Assert.Equal("missingId", (await test.Preview("import", 1)).Error);
    }

    [Fact]
    public async Task NewEpisodeOrReassignmentInvalidatesConfirmation()
    {
        using var test = new Scenario();
        await test.Setup(Sonarr);
        var preview = await test.Preview("cancel", 1);
        test.Arr.Count++;
        var error = await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.ConfirmAsync(preview.Token!.Value, new(), default));
        Assert.Equal("changed", error.Message);
        test.Arr.Count--;
        var import = await test.Preview("import", 1);
        test.Arr.Reassigned = true;
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.RecheckAsync(import.Token!.Value, [import.Files[0].Edit], default));
        Assert.Empty(test.Arr.Writes);
    }

    [Fact]
    public async Task ClosingPreviewOrSubmittingForeignFileNeverWrites()
    {
        using var test = new Scenario();
        await test.Setup(Sonarr);
        var preview = await test.Preview("import", 1, 2, 3);
        Assert.Equal(1, test.Arr.Proposals);
        var file = Assert.Single(preview.Files);
        Assert.Equal("part.mkv", file.Name);
        Assert.DoesNotContain("/private", JsonSerializer.Serialize(preview));
        Assert.DoesNotContain("secret-key", JsonSerializer.Serialize(preview));
        Assert.Empty(test.Arr.Writes);
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.RecheckAsync(preview.Token!.Value,
            [file.Edit with { FileId = Guid.NewGuid() }], default));
        await Assert.ThrowsAsync<QueueActionException>(() => test.Actions.ConfirmAsync(preview.Token!.Value, new(ImportMode: "copy"), default));
        Assert.Empty(test.Arr.Writes);
    }

    [Fact]
    public async Task MissingAndChangedFileProposalsDoNotStartAnImport()
    {
        using var test = new Scenario();
        await test.Setup(Radarr);
        test.Arr.FilePath = null;
        Assert.Equal("emptyFiles", (await test.Preview("import", 1)).Error);
        test.Arr.FilePath = "/folder/original.mkv";
        var preview = await test.Preview("import", 1);
        var edit = preview.Files[0].Edit with { MediaId = 8, QualityId = 4, LanguageIds = [2] };
        var check = await test.Actions.RecheckAsync(preview.Token!.Value, [edit], default);
        test.Arr.FilePath = "/folder/changed.mkv";
        var error = await Assert.ThrowsAsync<QueueActionException>(() =>
            test.Actions.ConfirmAsync(check.Token!.Value, new(ImportMode: "auto"), default));
        Assert.Equal("changed", error.Message);
        Assert.Equal("/api/v3/manualimport", Assert.Single(test.Arr.Writes));
    }

    [Fact]
    public async Task LostDeleteResponseChecksTheQueueInsteadOfResubmitting()
    {
        using var test = new Scenario();
        await test.Setup(Sonarr);
        var preview = await test.Preview("cancel", 1);
        test.Arr.LoseResponse = true;
        var outcome = await test.Actions.ConfirmAsync(preview.Token!.Value, new(true, true), default);
        Assert.Equal("success", outcome.State);
        Assert.Equal("/api/v3/queue/1?removeFromClient=true&blocklist=true&skipRedownload=false", Assert.Single(test.Arr.Writes));
        Assert.Equal(4, test.Arr.QueueReads);
    }

    [Theory]
    [InlineData(Radarr, "timeout", "success")]
    [InlineData(Radarr, "completed", "success")]
    [InlineData(Sonarr, "completed", "success")]
    [InlineData(Sonarr, "failed", "failed")]
    [InlineData(Sonarr, "partial", "unconfirmed")]
    public async Task OnlyCheckedFilesStartAndNewHistoryVerifiesEachEpisode(ArrApplicationKind kind, string result, string expected)
    {
        using var test = new Scenario();
        test.Arr.LoseResponse = result == "timeout";
        test.Arr.Result = test.Arr.LoseResponse ? "completed" : result;
        await test.Setup(kind);
        var preview = await test.Preview("import", kind == Sonarr ? [1, 2] : [1]);
        var edit = preview.Files[0].Edit with { MediaId = 8, QualityId = 4, LanguageIds = [2], EpisodeIds = kind == Sonarr ? [11, 12] : [] };
        var checkedPreview = await test.Actions.RecheckAsync(preview.Token!.Value, [edit], default);
        Assert.Equal("/api/v3/manualimport", Assert.Single(test.Arr.Writes));
        Assert.Equal(["Updated"], checkedPreview.Files[0].Reasons);
        var token = checkedPreview.Token!.Value;
        var started = await test.Actions.ConfirmAsync(token, new(ImportMode: "copy"), default);
        Assert.Equal("running", started.State);
        Assert.Equal(test.Arr.LoseResponse ? null : 99, started.CommandId);
        Assert.Equal("busy", (await test.Preview("cancel", 1)).Error);
        Assert.Equal("ManualImport", test.Arr.Command!["name"]!.ToString());
        Assert.Equal("copy", test.Arr.Command["importMode"]!.ToString());
        var file = Assert.Single(test.Arr.Command["files"]!.AsArray())!;
        Assert.Equal("/private/part.mkv", file["path"]!.ToString());
        Assert.Equal(8, file[kind == Sonarr ? "seriesId" : "movieId"]!.GetValue<int>());
        Assert.Equal(4, file["quality"]!["quality"]!["id"]!.GetValue<int>());
        Assert.Equal(2, file["languages"]![0]!["id"]!.GetValue<int>());
        if (kind == Sonarr) Assert.Equal([11, 12], file["episodeIds"]!.Deserialize<int[]>()!);
        await test.Actions.StartAsync(default);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        while (test.Actions.Status(token).State == "running") await Task.Delay(50, timeout.Token);
        var outcome = test.Actions.Status(token);
        Assert.Equal(expected, outcome.State);
        Assert.Equal(99, outcome.CommandId);
        Assert.Equal(2, test.Arr.Writes.Count);
        if (result == "partial") Assert.Equal([1], outcome.Succeeded);
        await test.Actions.StopAsync(default);
        var expectedInstance = new ArrInstanceEvent(kind, test.Id);
        Assert.Equal(expectedInstance, Assert.Single(test.Signals.Take()));
        test.EventClock.Advance(ArrEvents.QuietWindow);
        Assert.Equal(expectedInstance, Assert.Single(await test.Events.WaitForBatchAsync(timeout.Token)));
    }

    private sealed class Scenario : IDisposable
    {
        private readonly AuthTestAppFactory host = new();
        private readonly MemoryCache memory = new(new MemoryCacheOptions());
        private readonly QueueSnapshotCache cache = new(TimeProvider.System);
        private readonly HttpClient http;
        public readonly FakeArr Arr = new();
        public readonly QueueUpdateSignals Signals = new();
        public readonly FakeTimeProvider EventClock = new(DateTimeOffset.UtcNow);
        public ArrEvents Events { get; }
        public readonly string Id = UuidV7.Create();
        public QueueActions Actions { get; private set; } = null!;
        private ArrApplicationKind kind;
        private ArrInstanceSettings instance = null!;
        public Guid ConnectionId => cache.StateFor(kind, instance)!.Connection.Id;
        public async Task Refresh(string? url = null)
        {
            if (url is not null)
            {
                instance.BaseUrl = url;
                await host.Services.GetRequiredService<ISettingsService>().UpdateAsync(s => s.SonarrInstances.Single().BaseUrl = url, default);
            }
            cache.Publish(kind, instance, (await new ArrQueueClient(http).GetQueueAsync(kind, instance, default)).Entries);
        }


        public Scenario()
        {
            http = new(Arr);
            Events = new(EventClock);
        }

        public async Task Setup(ArrApplicationKind application)
        {
            kind = application;
            var settings = host.Services.GetRequiredService<ISettingsService>();
            instance = new() { Id = Id, Name = "Test", BaseUrl = "http://arr.invalid", ApiKey = "secret-key" };
            await settings.UpdateAsync(s => (kind == Sonarr ? s.SonarrInstances : s.RadarrInstances).Add(instance), default);
            var client = new ArrQueueClient(http);
            cache.Publish(kind, instance, (await client.GetQueueAsync(kind, instance, default)).Entries);
            Actions = new(client, settings, cache, Signals, Events, memory, TimeProvider.System);
        }

        public async Task<QueuePreview> Preview(string action, params int[] ids) =>
            Assert.Single((await Actions.PreviewAsync(new(kind, Id, ids, action), default)).Groups);

        public void Dispose()
        {
            Actions?.Dispose();
            memory.Dispose();
            http.Dispose();
            host.Dispose();
        }
    }

    private sealed class FakeArr : HttpMessageHandler
    {
        public int Count = 3;
        public bool Pending;
        public bool LoseResponse;
        public bool StartOnGrab;
        public bool ExistingDownload;
        public bool DifferentQueueId;
        public bool FailRecovery;
        public int QueueReads;
        public string? FilePath = "/private/part.mkv";
        public bool Reassigned;
        public string Result = "completed";
        public List<string> Writes { get; } = [];
        public int Proposals;
        public JsonNode? Command;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var uri = request.RequestUri!;
            if (request.Method != HttpMethod.Get) Writes.Add(uri.PathAndQuery);
            object response;
            switch (uri.AbsolutePath["/api/v3/".Length..])
            {
                case "queue":
                    QueueReads++;
                    if (FailRecovery && QueueReads == 3) throw new HttpRequestException();
                    response = new { totalRecords = Count, records = Enumerable.Range(1, Count).Select(i => new
                    {
                        id = !Pending && DifferentQueueId ? i + 10 : i, seriesId = 7, movieId = 7, episodeId = i + (Reassigned ? 20 : 10), title = "Release",
                        episode = new { seasonNumber = 1, episodeNumber = i }, downloadId = Pending && !(ExistingDownload && i == 3) ? null : "pack",
                        downloadClient = "Test Client",
                        status = Pending && i != 3 ? "delay" : "completed"
                    }) };
                    break;
                case "queue/grab/2":
                    Assert.Equal(HttpMethod.Post, request.Method);
                    Assert.Equal("secret-key", Assert.Single(request.Headers.GetValues("X-Api-Key")));
                    if (LoseResponse)
                    {
                        if (StartOnGrab) Pending = false;
                        throw new TaskCanceledException();
                    }
                    return new(HttpStatusCode.NoContent);
                case "manualimport" when request.Method == HttpMethod.Get:
                    Assert.True(uri.Query is "?downloadId=pack" or "?downloadId=pack&filterExistingFiles=false");
                    Proposals++;
                    response = FilePath is null ? Array.Empty<object>() : new[] { new { path = FilePath, downloadId = "pack", releaseGroup = "Original", movie = new { id = 7 },
                        size = 5368709120L, customFormatScore = -10, series = new { id = 7 }, episodes = new[] { new { id = 11 } }, quality = new { quality = new { id = 3 } },
                        languages = new[] { new { id = 1 } }, rejections = new[] { new { reason = "secret-key /private/part.mkv" } } } };
                    break;
                case "manualimport":
                    var files = (await request.Content!.ReadFromJsonAsync<JsonArray>(token))!;
                    var item = Assert.Single(files)!;
                    item["customFormatScore"] = 0;
                    item["rejections"] = JsonNode.Parse("""[{"reason":"Updated"}]""");
                    item["episodes"] = JsonNode.Parse("""[{"id":11},{"id":12}]""");
                    response = files;
                    break;
                case "series" or "movie": response = new[] { new { id = 8, title = "Test", year = 2020 } }; break;
                case "qualitydefinition": response = new[] { new { quality = new { id = 4, name = "HD" } } }; break;
                case "language": response = new[] { new { id = 2, name = "English" } }; break;
                case "episode":
                    response = new[] { 21, 12, 11 }.Select(id => new { id, seasonNumber = id / 10, episodeNumber = id % 10 });
                    break;
                case "command" when request.Method == HttpMethod.Get:
                    response = new[] { new { id = 99, name = "ManualImport", body = Command } };
                    break;
                case "command":
                    Command = await request.Content!.ReadFromJsonAsync<JsonNode>(token);
                    if (LoseResponse) throw new TaskCanceledException();
                    response = new { id = 99 };
                    break;
                case "command/99": response = new { status = Result == "partial" ? "completed" : Result }; break;
                case "history":
                    int count = Command is null ? 0 : Result == "partial" ? 1 : 2;
                    response = new { totalRecords = count, records = Enumerable.Range(1, count).Select(i => new
                    {
                        id = i, seriesId = 8, movieId = 8, episodeId = 10 + i, eventType = "downloadFolderImported",
                        downloadId = "pack", data = new { droppedPath = "/private/part.mkv" }
                    }) };
                    break;
                default:
                    Assert.Equal(HttpMethod.Delete, request.Method);
                    if (LoseResponse)
                    {
                        Count = 0;
                        throw new TaskCanceledException();
                    }
                    response = new { };
                    break;
            }
            return new(HttpStatusCode.OK) { Content = JsonContent.Create(response) };
        }
    }
}
