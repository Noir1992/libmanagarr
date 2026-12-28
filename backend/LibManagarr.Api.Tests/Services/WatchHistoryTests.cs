using System.Net;
using System.Text;
using System.Text.Json;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using LibManagarr.Api.Services.Backup;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging.Abstractions;

namespace LibManagarr.Api.Tests.Services;

public sealed class WatchHistoryTests : IDisposable
{
    private static readonly DateTimeOffset January = new(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
    private static readonly WatchTotals Empty = new(new(0, 2), new(0, 0));
    private static readonly WatchTotals Seen = new(new(1, 2), new(0, 0));
    private static readonly MediaServer Server = new("home", "Server", "https://jellyfin", "key",
        ["movies"], ["alex"], []);
    private readonly TestStorageEnvironment root = new();
    private readonly StoragePaths paths;
    private readonly FakeTimeProvider clock = new(January.AddMonths(4));
    private readonly PlaybackStore store;

    public WatchHistoryTests()
    {
        paths = new(root, null);
        Directory.CreateDirectory(paths.ConfigDirectory);
        store = new(paths, new BackupOperationCoordinator(clock));
    }

    public void Dispose() => root.Dispose();

    private SqliteConnection Open()
    {
        var db = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = paths.DatabasePath }.ToString());
        db.Open();
        return db;
    }

    private static WatchPoint Point(DateTimeOffset date, WatchTotals library) =>
        new(date, library, [new("original", "Original", library, null)], 2);

    private void Legacy(params WatchPoint[] samples)
    {
        using var db = Open();
        using var command = db.CreateCommand();
        command.CommandText = "CREATE TABLE watch_points (id INTEGER PRIMARY KEY, occurred_at INTEGER NOT NULL, payload TEXT NOT NULL)";
        command.ExecuteNonQuery();
        foreach (var sample in samples)
        {
            command.Parameters.Clear();
            command.CommandText = "INSERT INTO watch_points(occurred_at,payload) VALUES ($at,$data)";
            command.Parameters.AddWithValue("$at", sample.OccurredAt.ToUnixTimeMilliseconds());
            command.Parameters.AddWithValue("$data", JsonSerializer.Serialize(sample));
            command.ExecuteNonQuery();
        }
    }

    [Fact]
    public async Task MigrationPreservesObservationsAndReplaysAcrossMonths()
    {
        var february = January.AddMonths(1);
        WatchPoint[] points = [Point(January, Empty), Point(January.AddHours(1), Empty), Point(february, Seen),
            Point(february.AddMinutes(36), Empty), Point(february.AddDays(1), Seen), Point(January.AddMonths(2), Seen)];
        Legacy(points);
        await store.InitializeAsync(default);
        await store.InitializeAsync(default);
        var all = await store.HistoryAsync(null, null, default);
        Assert.Equal(JsonSerializer.Serialize(points), JsonSerializer.Serialize(all));
        var range = await store.TimelineAsync(february.AddMinutes(10), february.AddHours(1), default);
        Assert.Equal(Seen, range.Initial!.Library);
        Assert.Equal(february.AddMinutes(10), range.Initial.OccurredAt);
        Assert.Equal(Empty, Assert.Single(range.Changes).Library);
        Assert.Equal(february.AddHours(1), range.Through);
        var quiet = await store.TimelineAsync(february.AddHours(2), february.AddHours(4), default);
        Assert.Empty(quiet.Changes);
        Assert.Equal(Empty, quiet.Initial!.Library);
        Assert.Empty((await store.TimelineAsync(January.AddMonths(3), null, default)).Changes);
        using var db = Open();
        using var query = db.CreateCommand();
        query.CommandText = "SELECT COUNT(*) FROM watch_checkpoints";
        Assert.Equal(2L, query.ExecuteScalar());
    }

    [Fact]
    public async Task InvalidLegacyRowsRollBackMigration()
    {
        Legacy(Point(January, Empty));
        using var db = Open();
        using var command = db.CreateCommand();
        command.CommandText = "INSERT INTO watch_points VALUES (2,1999999999999,'bad')";
        command.ExecuteNonQuery();
        await Assert.ThrowsAsync<JsonException>(() => store.InitializeAsync(default));
        command.CommandText = "SELECT COUNT(*) FROM watch_points";
        Assert.Equal(2L, command.ExecuteScalar());
    }

    [Fact]
    public async Task OnlyChangesAreStoredAndRemovedUsersAreReplayed()
    {
        await store.InitializeAsync(default);
        var initial = Point(January, Empty);
        var same = initial with { OccurredAt = January.AddMonths(1) };
        await store.SaveAsync(store.Servers, [Server], [], initial, default);
        await store.SaveAsync(store.Servers, store.Servers, [], same, default);
        var unchanged = await store.TimelineAsync(null, null, default);
        Assert.Single(unchanged.Changes);
        Assert.Equal(same.OccurredAt, unchanged.Through);
        var removed = same with { OccurredAt = same.OccurredAt.AddHours(1), Users = [] };
        await store.SaveAsync(store.Servers, store.Servers, [], removed, default);
        var events = await store.TimelineAsync(null, null, default);
        Assert.Equal("original", Assert.Single(events.Changes[1].Removed));
        Assert.Null(events.Changes[1].Library);
        Assert.Empty((await store.HistoryAsync(null, null, default)).Last().Users);
    }

    private sealed class Settings : ISettingsService
    {
        public AppSettings Value { get; } = new()
        {
            RadarrSnapshots = [new() { Movies = [new() { TmdbId = 1, File = new() { CreatedAt = January } }] }],
            Seerr = new() { BaseUrl = "https://seerr", ApiKey = "key" }
        };
        public Task<AppSettings> GetAsync(CancellationToken token) => Task.FromResult(Value);
        public Task<AppSettings> SaveAsync(AppSettings settings, CancellationToken token) => throw new NotSupportedException();
    }

    private sealed class FakeMedia : HttpMessageHandler
    {
        public Guid Item { get; } = Guid.NewGuid();
        public string ServerId { get; set; } = "home";
        public bool Seen { get; set; } = true;
        public int FullReads { get; private set; }
        public int SingleReads { get; private set; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            string path = request.RequestUri!.AbsolutePath;
            if (path == "/Items") FullReads++;
            if (path.StartsWith("/Items/")) SingleReads++;
            object item = new { Type = "Movie", Id = Item.ToString("N"), ProviderIds = new { Tmdb = "1" },
                UserData = new { Played = Seen, LastPlayedDate = January.AddDays(5) } };
            object response = path switch
            {
                "/System/Info/Public" => new { Id = ServerId },
                "/Users" => new[] { new { Id = "alex", Name = "Alex" } },
                "/Library/VirtualFolders" => new[] { new { ItemId = "movies", Name = "Films" } },
                "/Items" => new { TotalRecordCount = 1, Items = new[] { item } },
                "/api/v1/user" => new { pageInfo = new { results = 1 }, results = new[] { new { id = 7, jellyfinUserId = "alex" } } },
                "/api/v1/request" => new { pageInfo = new { results = 1 }, results = new[] { new { requestedBy = new { id = 7 },
                    media = new { mediaType = "movie", tmdbId = 1 }, status = 2, createdAt = January.AddDays(2) } } },
                _ when path == $"/Items/{Item:N}" => item,
                _ => throw new InvalidDataException(path)
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(JsonSerializer.Serialize(response), Encoding.UTF8, "application/json")
            });
        }
    }

    private string? RememberedServer()
    {
        using var db = Open();
        using var query = db.CreateCommand();
        query.CommandText = "SELECT group_concat(server_id) FROM playback_server_identities";
        return query.ExecuteScalar() as string;
    }

    [Fact]
    public async Task LegacyDuplicatesKeepFirstMappingAndRejectReplacementAfterBackupRestore()
    {
        await store.InitializeAsync(default);
        await store.SaveAsync(store.Servers, [Server, Server with { Id = "duplicate" }], [], null, default);
        var handler = new FakeMedia();
        using HttpClient client = new(handler);
        var sync = new PlaybackService(store, [new JellyfinPlaybackProvider(client)], new Settings(), new SeerrClient(client),
            clock, NullLogger<PlaybackService>.Instance);
        await sync.ExecuteAsync(default);
        Assert.Equal(2, store.Users.Length);
        Assert.Equal(Server.Id, RememberedServer());
        clock.Advance(TimeSpan.FromMinutes(15));
        await sync.ExecuteAsync(default);
        using var backup = new SqliteConnection("Data Source=:memory:");
        backup.Open();
        using (var db = Open()) db.BackupDatabase(backup);
        await store.SaveAsync(store.Servers, [], [], null, default, deleteHistory: true);
        Assert.Null(RememberedServer());
        using (var db = Open()) backup.BackupDatabase(db);
        await store.InitializeAsync(default);
        var last = clock.GetUtcNow();
        Assert.Equal(new PlaybackHistoryStatus(true, true, last), store.Status);
        handler.ServerId = "replacement";
        clock.Advance(TimeSpan.FromDays(1));
        await Assert.ThrowsAsync<InvalidDataException>(() => sync.ExecuteAsync(default));
        Assert.Equal(last, store.Status.LastObserved);
        Assert.Equal(Server.Id, RememberedServer());
        Assert.Equal(2, store.Users.Length);
    }

    [Fact]
    public async Task FailedClearRollsBackAndSuccessfulClearAllowsNewSeed()
    {
        await store.InitializeAsync(default);
        await store.SaveAsync(store.Servers, [Server], [], null, default);
        using HttpClient client = new(new FakeMedia());
        var sync = new PlaybackService(store, [new JellyfinPlaybackProvider(client)], new Settings(), new SeerrClient(client),
            clock, NullLogger<PlaybackService>.Instance);
        await sync.ExecuteAsync(default);
        var before = store.Status;
        using var db = Open();
        using var sql = db.CreateCommand();
        sql.CommandText = """
            CREATE TRIGGER reject_clear BEFORE DELETE ON playback_server_identities
            BEGIN SELECT RAISE(ABORT, 'forced error'); END;
            """;
        sql.ExecuteNonQuery();
        await Assert.ThrowsAsync<SqliteException>(() => store.SaveAsync(store.Servers, [], [], null, default, deleteHistory: true));
        Assert.Equal(before, store.Status);
        Assert.Single(store.Users);
        await store.InitializeAsync(default);
        Assert.Equal(before, store.Status);
        Assert.Single(store.Users);
        Assert.Equal(Server.Id, RememberedServer());
        Assert.Contains(await store.HistoryAsync(null, null, default), point => point.Estimated);
        sql.CommandText = "DROP TRIGGER reject_clear";
        sql.ExecuteNonQuery();
        await store.SaveAsync(store.Servers, [], [], null, default, deleteHistory: true);
        Assert.Equal(new PlaybackHistoryStatus(false, false, null), store.Status);
        Assert.Empty(store.Users);
        sql.CommandText = """
            SELECT (SELECT count(*) FROM watch_events) + (SELECT count(*) FROM watch_head) +
                (SELECT count(*) FROM watch_checkpoints) + (SELECT count(*) FROM watch_seed_pending) +
                (SELECT count(*) FROM playback_server_identities)
            """;
        Assert.Equal(0L, sql.ExecuteScalar());
        await store.SaveAsync(store.Servers, [Server], [], null, default);
        await sync.ExecuteAsync(default);
        Assert.Contains(await store.HistoryAsync(null, null, default), point => point.Estimated);
    }

    [Fact]
    public async Task PreviouslyDisabledConnectionParticipatesInSyncAfterReload()
    {
        await store.InitializeAsync(default);
        await store.SaveAsync(store.Servers, [Server], [], null, default);
        using (var db = Open())
        using (var command = db.CreateCommand())
        {
            command.CommandText = "UPDATE playback_state SET servers=json_set(servers, '$[0].Enabled', json('false'))";
            command.ExecuteNonQuery();
        }
        await store.InitializeAsync(default);
        var handler = new FakeMedia();
        using HttpClient client = new(handler);
        var sync = new PlaybackService(store, [new JellyfinPlaybackProvider(client)], new Settings(), new SeerrClient(client),
            clock, NullLogger<PlaybackService>.Instance);
        await sync.ExecuteAsync(default);
        Assert.Equal(1, handler.FullReads);
        Assert.Equal("home/alex", Assert.Single(store.Users).Id);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task BackfillStopsAtMeasuredHistoryAndTargetedCallbacksDoNotCreateDuplicates(bool migrated)
    {
        if (migrated) Legacy(Point(January.AddMonths(2), Empty));
        await store.InitializeAsync(default);
        string secret = ArrWebhookCredentials.CreateToken();
        await store.SaveAsync(store.Servers, [Server with { WebhookSecret = secret }], [], null, default);
        var handler = new FakeMedia();
        using HttpClient client = new(handler);
        var sync = new PlaybackService(store, [new JellyfinPlaybackProvider(client)], new Settings(), new SeerrClient(client),
            clock, NullLogger<PlaybackService>.Instance);
        await sync.ExecuteAsync(default);
        var points = await store.HistoryAsync(null, null, default);
        Assert.Equal(3, points.Count(p => p.Estimated));
        Assert.Equal(new WatchCount(0, 1), points[0].Library.Movies);
        Assert.Equal(new WatchCount(0, 1), points[1].Users[0].Requests!.Movies);
        Assert.Equal(new WatchCount(1, 1), points[2].Library.Movies);
        Assert.Equal(new WatchCount(1, 1), points[2].Users[0].Requests!.Movies);
        if (migrated) Assert.Equal("original", Assert.Single(points[3].Users).Id);
        Assert.False(points.Last().Estimated);
        var notice = new PlaybackNotice("home", "alex", handler.Item, secret);
        handler.Seen = false;
        clock.Advance(TimeSpan.FromMinutes(3));
        await sync.ReceiveAsync(notice with { Secret = "wrong" }, default);
        await sync.ReceiveAsync(notice, default);
        await sync.ReceiveAsync(notice, default);
        Assert.Equal(secret, store.Servers[0].WebhookSecret);
        Assert.Equal(1, handler.FullReads);
        Assert.Equal(2, handler.SingleReads);
        var updated = await store.HistoryAsync(null, null, default);
        Assert.Equal(points.Count + 1, updated.Count);
        Assert.Equal(new WatchCount(0, 1), updated.Last().Library.Movies);
        Assert.Equal(new WatchCount(0, 1), updated.Last().Users[0].Requests!.Movies);
        await store.InitializeAsync(default);
        await sync.ExecuteAsync(default);
        Assert.Equal(3, (await store.HistoryAsync(null, null, default)).Count(p => p.Estimated));
    }
}
