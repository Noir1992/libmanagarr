using System.Net;
using System.Text;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using LibManagarr.Api.Services.Backup;
using Microsoft.Extensions.Logging.Abstractions;

namespace LibManagarr.Api.Tests.Services;

public sealed class PlaybackTests
{
    private static readonly MediaServer Server = new("home", "Home", "http://jellyfin", "test-token",
        ["movies"], ["alex"], []);
    private static readonly PlaybackItem Film = new(101);
    private static readonly PlaybackItem First = new(12, 1, 1);
    private static readonly PlaybackItem Second = new(12, 1, 2);
    private static readonly PlaybackItem Third = new(12, 2, 1);

    private sealed class Handler(Func<HttpRequestMessage, string> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(respond(request), Encoding.UTF8, "application/json")
            });
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"Id":" "}""")]
    [InlineData("null")]
    public async Task MissingServerIdentityFails(string json)
    {
        using HttpClient http = new(new Handler(_ => json));
        await Assert.ThrowsAsync<InvalidDataException>(() => new JellyfinPlaybackProvider(http).ReadServerIdAsync(Server, default));
    }

    [Fact]
    public async Task InvalidPublicInfoJsonFails()
    {
        using HttpClient http = new(new Handler(_ => "{"));
        await Assert.ThrowsAsync<System.Text.Json.JsonException>(() => new JellyfinPlaybackProvider(http).ReadServerIdAsync(Server, default));
    }

    [Fact]
    public async Task NormalizesPublicServerGuid()
    {
        var id = Guid.NewGuid();
        using HttpClient http = new(new Handler(request =>
        {
            Assert.Equal("/System/Info/Public", request.RequestUri!.AbsolutePath);
            return System.Text.Json.JsonSerializer.Serialize(new { Id = id.ToString("D").ToUpperInvariant() });
        }));
        Assert.Equal(id.ToString("N"), await new JellyfinPlaybackProvider(http).ReadServerIdAsync(Server, default));
    }

    private static string Jellyfin(HttpRequestMessage request)
    {
        Assert.Equal("MediaBrowser", request.Headers.Authorization?.Scheme);
        Assert.Equal("Token=\"test-token\"", request.Headers.Authorization?.Parameter);
        var url = request.RequestUri!;
        return url.AbsolutePath switch
        {
            "/System/Info/Public" => """{"Id":"home"}""",
            "/Users" => """[{"Id":"alex","Name":"Alex"}]""",
            "/Library/VirtualFolders" => """[{"ItemId":"movies","Name":"Films"}]""",
            "/Items" when url.Query.Contains("StartIndex=0") => """
                {"TotalRecordCount":5,"Items":[
                 {"Type":"Movie","Id":"m","ProviderIds":{"Tmdb":"101"},"UserData":{"Played":false,"PlaybackPositionTicks":20}},
                 {"Type":"Series","Id":"s","ProviderIds":{"Tvdb":"12"}}]}
                """,
            "/Items" when url.Query.Contains("StartIndex=2") => """
                {"TotalRecordCount":5,"Items":[
                 {"Type":"Episode","Id":"a","SeriesId":"s","ParentIndexNumber":1,"IndexNumber":1,"IndexNumberEnd":2,"UserData":{"Played":true}},
                 {"Type":"Episode","Id":"b","SeriesId":"s","ParentIndexNumber":2,"IndexNumber":1,"UserData":{"Played":false}},
                 {"Type":"Movie","Id":"c","ProviderIds":{},"UserData":{"Played":true}}]}
                """,
            _ => throw new InvalidDataException()
        };
    }

    private static string Requests(HttpRequestMessage request) => request.RequestUri!.AbsolutePath switch
    {
        "/api/v1/user" => """{"pageInfo":{"results":1},"results":[{"id":7,"jellyfinUserId":"alex"}]}""",
        "/api/v1/request" => """
            {"pageInfo":{"results":5},"results":[
             {"status":2,"requestedBy":{"id":7},"media":{"mediaType":"movie","tmdbId":101}},
             {"status":2,"requestedBy":{"id":7},"media":{"mediaType":"movie","tmdbId":101}},
             {"status":3,"requestedBy":{"id":7},"media":{"mediaType":"movie","tmdbId":102}},
             {"status":2,"requestedBy":{"id":7},"media":{"mediaType":"tv","tmdbId":33},"seasons":[{"seasonNumber":1}]},
             {"status":2,"requestedBy":{"id":8},"media":{"mediaType":"tv","tmdbId":33},"seasons":[{"seasonNumber":2}]}]}
            """,
        "/api/v1/tv/33" => """{"externalIds":{"tvdbId":12}}""",
        _ => throw new InvalidDataException()
    };

    [Fact]
    public async Task PagedImport_CountsCombinedEpisodesAndOnlyOwnAvailableRequests()
    {
        using HttpClient client = new(new Handler(Jellyfin));
        var provider = new JellyfinPlaybackProvider(client);
        var result = await provider.ReadAsync(Server, default);
        Assert.Equal("missingTmdb", Assert.Single(result.Issues).Reason);
        var alex = Assert.Single(result.Users);
        Assert.Equal(PlaybackStatus.Started, alex.Items[Film.Key]);
        Assert.Equal(PlaybackStatus.Watched, alex.Items[Second.Key]);
        Assert.Equal(PlaybackStatus.Unwatched, alex.Items[Third.Key]);

        using HttpClient api = new(new Handler(Requests));
        var seerr = new SeerrClient(api);
        SeerrInstanceSettings instance = new() { BaseUrl = "http://seerr", ApiKey = "test-key" };
        var users = await seerr.PlaybackUsersAsync(instance, default);
        alex = PlaybackService.ResolveAccount(alex, users);
        Assert.Equal("7", alex.SeerrId);
        Assert.Null(PlaybackService.ResolveAccount(alex with { SeerrId = "-" }, users).SeerrId);
        HashSet<PlaybackItem> inventory = [Film, First, Second, Third];
        var requests = await seerr.PlaybackRequestsAsync(instance, inventory, default);
        Assert.Equal(3, requests["7"].Count);
        Assert.Contains(Third.Key, requests["8"]);
        var other = new PlaybackUser("other", "Other", new() { [Film.Key] = PlaybackStatus.Watched,
            [First.Key] = PlaybackStatus.Watched }, null);
        var point = PlaybackService.Measure(DateTimeOffset.UnixEpoch, inventory, [alex, other], requests, 1);
        Assert.Equal(new WatchTotals(new(1, 1), new(2, 3)), point.Library);
        Assert.Equal(new WatchTotals(new(0, 1), new(2, 2)), point.Users[0].Requests);
        Assert.Null(point.Users[1].Requests);
    }

    [Fact]
    public async Task Inspection_ReadsEachLibraryOnceWithoutUsersOrWatchData()
    {
        List<Uri> requests = [];
        using HttpClient client = new(new Handler(request =>
        {
            requests.Add(request.RequestUri!);
            return Jellyfin(request);
        }));
        var result = await new JellyfinPlaybackProvider(client).InspectAsync(Server with { UserIds = ["alex", "sam"] }, default);
        Assert.Equal("missingTmdb", Assert.Single(result.Issues).Reason);
        var keys = Assert.Single(result.Users).Items.Keys;
        Assert.Contains(Film.Key, keys);
        Assert.Contains(Second.Key, keys);
        Assert.Contains(Third.Key, keys);
        Assert.DoesNotContain(requests, url => url.AbsolutePath == "/Users");
        Assert.Contains(First.ProviderId, result.SeriesIds);
        var items = requests.Where(url => url.AbsolutePath == "/Items").ToArray();
        Assert.Equal(2, items.Length);
        Assert.All(items, url => Assert.DoesNotContain("UserId", url.Query));
        Assert.All(items, url => Assert.Contains("EnableUserData=false", url.Query));
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            new JellyfinPlaybackProvider(client).InspectAsync(Server with { LibraryIds = ["gone"] }, default));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Items_AreNeverCollapsedIntoCollections(bool inspect)
    {
        List<Uri> requests = [];
        using HttpClient client = new(new Handler(request =>
        {
            requests.Add(request.RequestUri!);
            return Jellyfin(request);
        }));
        JellyfinPlaybackProvider provider = new(client);
        await (inspect ? provider.InspectAsync(Server, default) : provider.ReadAsync(Server, default));
        var items = requests.Where(url => url.AbsolutePath == "/Items").ToArray();
        Assert.NotEmpty(items);
        Assert.All(items, url => Assert.Contains("CollapseBoxSetItems=false", url.Query));
    }

    [Fact]
    public async Task Diagnostics_ExplainMissingJellyfinMetadataOncePerItemAcrossUsers()
    {
        using HttpClient client = new(new Handler(request => request.RequestUri!.AbsolutePath switch
        {
            "/Users" => """[{"Id":"alex","Name":"Alex"},{"Id":"sam","Name":"Sam"}]""",
            "/Items" => """
                {"TotalRecordCount":7,"Items":[
                  {"Type":"Movie","Id":"m","Name":"Arrival","ProviderIds":{"Tmdb":"?"},"UserData":{}},
                  {"Type":"Series","Id":"s","Name":"Ocean","ProviderIds":{"Tvdb":"1"}},
                  {"Type":"Series","Id":"t","Name":"Earth"},
                  {"Type":"Episode","Id":"a","SeriesId":"t","ParentIndexNumber":0,"IndexNumber":1,"Name":"Pilot","UserData":{}},
                  {"Type":"Episode","Id":"b","SeriesId":"s","ParentIndexNumber":2,"UserData":{}},
                  {"Type":"Episode","Id":"c","SeriesId":"s","ParentIndexNumber":2,"IndexNumber":3,"IndexNumberEnd":1,"UserData":{}},
                  {"Type":"Episode","Id":"d","SeriesName":"Sky","ParentIndexNumber":1,"IndexNumber":2,"UserData":{}}]}
                """,
            _ => Jellyfin(request)
        }));
        var result = await new JellyfinPlaybackProvider(client).ReadAsync(Server with { UserIds = ["alex", "sam"] }, default);
        Assert.Equal(2, result.Users.Count);
        var issues = result.Issues.ToDictionary(i => i.Reference);
        Assert.Equal(5, issues.Count);
        Assert.Equal(new PlaybackIssue("Jellyfin", "Arrival", "m", "missingTmdb"), issues["m"]);
        Assert.Equal("Earth S00E01 · Pilot", issues["a"].Title);
        Assert.Equal("missingTvdb", issues["a"].Reason);
        Assert.Equal("Ocean S02E?", issues["b"].Title);
        Assert.Equal("missingNumber", issues["b"].Reason);
        Assert.Equal("invalidRange", issues["c"].Reason);
        Assert.Equal("missingSeries", issues["d"].Reason);
        Assert.Equal("Sky S01E02", issues["d"].Title);
    }

    [Fact]
    public void Diagnostics_LimitArrIssuesToFilesWithoutAnyMatchOnThisServer()
    {
        var settings = new AppSettings
        {
            RadarrSnapshots = [new() { InstanceName = "Films", Movies = [
                new() { Title = "Missing ID", MovieId = 23 },
                new() { Title = "No file", HasFile = false },
                new() { Title = "Available", TmdbId = 101 },
                new() { Title = "Unavailable", TmdbId = 202 },
                new() { Title = "Duplicate", TmdbId = 202 }
            ] }],
            SonarrSnapshots = [new() { Series = [
                new() { Title = "Sky", SeriesId = 7, Seasons = [new() { SeasonNumber = 1, Episodes = [new() { EpisodeNumber = 3 }] }] },
                new() { Title = "Planet", TvdbId = 12, Seasons = [new() { SeasonNumber = 1, Episodes = [
                    new() { EpisodeNumber = 1 }, new() { EpisodeNumber = 2 }, new() { EpisodeNumber = 3, HasFile = false }
                ] }] },
                new() { Title = "Moon", TvdbId = 13, Seasons = [new() { SeasonNumber = 1, Episodes = [
                    new() { EpisodeNumber = 1 }, new() { EpisodeNumber = 2 }
                ] }] }
            ] }]
        };
        var result = new PlaybackResult([
            new("home/a", "A", new() { [First.Key] = PlaybackStatus.Unwatched }, null),
            new("home/b", "B", new() { [Film.Key] = PlaybackStatus.Started }, null)
        ], [new("Jellyfin", "Arrival", "abc", "missingTmdb")]);
        result.SeriesIds.Add(12);
        var issues = PlaybackService.Diagnose(settings, result).ToArray();
        Assert.Equal(6, issues.Length);
        Assert.Contains(result.Issues.Single(), issues);
        Assert.Contains(new PlaybackIssue("Radarr · Films", "Missing ID", "#23", "missingTmdb"), issues);
        Assert.Contains(new PlaybackIssue("Radarr · Films", "Unavailable", "TMDB 202", "notFound"), issues);
        Assert.Contains(new PlaybackIssue("Sonarr", "Sky S01E03", "#7", "missingTvdb"), issues);
        Assert.Contains(new PlaybackIssue("Sonarr", "Planet S01E02", "TVDB 12", "episodeNotFound"), issues);
        Assert.Contains(new PlaybackIssue("Sonarr", "Moon", "TVDB 13", "seriesNotFound"), issues);
    }

    [Fact]
    public void Filter_CombinesUsersPerEpisodeAndKeepsUnknownSeparate()
    {
        var a = new PlaybackUser("a", "A", new() { [First.Key] = PlaybackStatus.Watched,
            [Second.Key] = PlaybackStatus.Unwatched, [Film.Key] = PlaybackStatus.Started }, null);
        var b = new PlaybackUser("b", "B", new() { [Second.Key] = PlaybackStatus.Watched }, null);
        Assert.True(PlaybackFilter.Matches([Film], [a], "started"));
        Assert.False(PlaybackFilter.Matches([Film], [a], null));
        Assert.True(PlaybackFilter.Matches([First, Second], [a], "started"));
        Assert.True(PlaybackFilter.Matches([First, Second], [a], null));
        Assert.True(PlaybackFilter.Matches([First, Second], [a, b], "watched"));
        Assert.True(PlaybackFilter.Matches([Second], [a], "unwatched"));
        Assert.False(PlaybackFilter.Matches([Third], [a], "unwatched"));
        Assert.False(PlaybackFilter.Matches([First, Third], [a], "started"));
        Assert.False(PlaybackFilter.Matches([], [a], "watched"));
    }

    private sealed class Settings : ISettingsService
    {
        public AppSettings Value { get; } = new()
        {
            RadarrSnapshots = [new() { Movies = [new() { TmdbId = 101 }] }],
            Seerr = new() { BaseUrl = "http://seerr", ApiKey = "test-key" }
        };
        public Task<AppSettings> GetAsync(CancellationToken token) => Task.FromResult(Value);
        public Task<AppSettings> SaveAsync(AppSettings settings, CancellationToken token) => throw new NotSupportedException();
    }

    [Fact]
    public async Task Sync_PreservesCompleteStateAcrossFailuresAndRestarts()
    {
        using var root = new TestStorageEnvironment();
        StoragePaths paths = new(root, null);
        Directory.CreateDirectory(paths.ConfigDirectory);
        FakeTimeProvider clock = new(DateTimeOffset.UtcNow);
        BackupOperationCoordinator writes = new(clock);
        PlaybackStore store = new(paths, writes);
        await store.InitializeAsync(default);
        bool incomplete = false;
        using HttpClient jellyfin = new(new Handler(req => incomplete && req.RequestUri!.Query.Contains("StartIndex=2")
            ? """{"TotalRecordCount":5,"Items":[]}""" : Jellyfin(req)));
        using HttpClient seerr = new(new Handler(_ => throw new HttpRequestException()));
        var settings = new Settings();
        var service = new PlaybackService(store, [new JellyfinPlaybackProvider(jellyfin)], settings,
            new SeerrClient(seerr), clock, NullLogger<PlaybackService>.Instance);
        await service.ExecuteAsync(default);
        Assert.Empty(await store.HistoryAsync(null, null, default));
        await store.SaveAsync(store.Servers, [Server], [], null, default);
        await Assert.ThrowsAsync<InvalidDataException>(() => service.ExecuteAsync(default));
        Assert.Single(store.Users);
        var first = Assert.Single(await store.HistoryAsync(null, null, default));
        Assert.Null(first.Users.Single().Requests);
        incomplete = true;
        await Assert.ThrowsAsync<InvalidDataException>(() => service.ExecuteAsync(default));
        incomplete = false;
        settings.Value.Seerr = null;
        settings.Value.RadarrSnapshots[0].Movies.Clear();
        await Assert.ThrowsAsync<InvalidDataException>(() => service.ExecuteAsync(default));
        settings.Value.RadarrSnapshots[0].Movies.Add(new() { TmdbId = 101 });
        clock.Advance(TimeSpan.FromHours(1));
        await service.ExecuteAsync(default);
        var reopened = new PlaybackStore(paths, writes);
        await reopened.InitializeAsync(default);
        Assert.Equal("Alex · Home", Assert.Single(reopened.Users).Name);
        Assert.Equal(2, (await reopened.HistoryAsync(null, null, default)).Count);
        Assert.Single(await reopened.HistoryAsync(clock.GetUtcNow(), null, default));
        Assert.Single(await reopened.HistoryAsync(null, first.OccurredAt, default));
        await Assert.ThrowsAsync<InvalidOperationException>(() => reopened.SaveAsync([], [], [], null, default));
    }
}
