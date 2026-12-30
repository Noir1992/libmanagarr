using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;

namespace LibManagarr.Api.Tests.Services;

public sealed class RequestLiveTests
{

    [Fact]
    public async Task CentralPollingStopsAfterConfigureResumesAfterDisableAndNeverRunsWithoutSeerr()
    {
        Settings settings = new();
        RequestUpdateSignals signals = new();
        JsonObject remote = JsonNode.Parse("""{"enabled":false,"types":0,"options":{"jsonPayload":"{}"}}""")!.AsObject();
        int reads = 0;
        int configurationReads = 0;
        using Handler handler = new(async (request, token) =>
        {
            if (request.RequestUri!.AbsolutePath == "/api/v1/status") return Json(new { version = "3.5.2" });
            if (request.RequestUri.AbsolutePath == "/api/v1/request/count")
            { Interlocked.Increment(ref reads); return Json(new { pending = 1 }); }
            if (request.Method == HttpMethod.Post) remote = (await request.Content!.ReadFromJsonAsync<JsonObject>(token))!;
            else Interlocked.Increment(ref configurationReads);
            return Json(remote);
        });
        using HttpClient http = new(handler);
        SeerrClient client = new(http);
        SeerrWebhookService webhook = new(settings, client, signals, handler.Operations, handler.Issues.Check);
        RequestCountService counts = new(settings, client, TimeProvider.System, signals, new Lifetime());
        IntervalClock clock = new();
        using RequestUpdatesBackgroundService background = new(signals, counts, webhook, settings, clock,
            NullLogger<RequestUpdatesBackgroundService>.Instance);
        await background.StartAsync(default);
        try
        {
            await Until(() => clock.HasInterval && Volatile.Read(ref reads) == 1);
            Assert.Equal(1, configurationReads);
            clock.Tick();
            await Until(() => clock.HasInterval && Volatile.Read(ref reads) == 2);
            Assert.Equal(1, configurationReads);

            using var updates = counts.Subscribe();
            await webhook.ConfigureAsync("http://app/api/seerr/events", default);
            await updates.Reader.ReadAsync().AsTask().WaitAsync(TimeSpan.FromSeconds(5));
            await Until(() => !clock.HasInterval);
            int afterConfigure = reads;
            int checksAfterConfigure = configurationReads;
            clock.Tick();
            await Task.Delay(150);
            Assert.Equal(afterConfigure, reads);
            Assert.Equal(checksAfterConfigure, configurationReads);

            await webhook.DeleteAsync(default);
            await Until(() => clock.HasInterval && Volatile.Read(ref reads) > afterConfigure);
            int afterDelete = reads;
            clock.Tick();
            await Until(() => clock.HasInterval && Volatile.Read(ref reads) > afterDelete);

            settings.Value.Seerr = null;
            signals.SettingsChanged();
            await Until(() => !clock.HasInterval);
            Assert.Equal("notConfigured", (await counts.GetAsync(false, default)).Status);
            int withoutSeerr = reads;
            clock.Tick();
            await Task.Delay(150);
            Assert.Equal(withoutSeerr, reads);
        }
        finally { await background.StopAsync(default); }
    }

    [Fact]
    public async Task PinnedSeerrReleaseReceivesItsRequiredJsonStringWithoutClientBase64()
    {
        Settings settings = new();
        JsonObject remote = JsonNode.Parse("""{"enabled":false,"types":0,"options":{"jsonPayload":{}}}""")!.AsObject();
        using Handler handler = new(async (request, token) =>
        {
            if (request.RequestUri!.AbsolutePath == "/api/v1/status") return Json(new { version = "3.0.1" });
            if (request.Method == HttpMethod.Post)
            {
                remote = (await request.Content!.ReadFromJsonAsync<JsonObject>(token))!;
                string payload = remote["options"]!["jsonPayload"]!.GetValue<string>();
                Assert.Equal(SeerrWebhookService.Payload, JsonSerializer.Deserialize<string>(payload));
                // Emulate 3.0.1's GET: its server decodes the JSON string once.
                remote["options"]!["jsonPayload"] = JsonSerializer.Deserialize<string>(payload);
            }
            return Json(remote);
        });
        SeerrWebhookService webhook = new(settings, new(new HttpClient(handler)), new(), handler.Operations, handler.Issues.Check);
        Assert.True((await webhook.ConfigureAsync("http://app/api/seerr/events", default)).Configured);
    }

    [Fact]
    public async Task ParallelRefreshesShareReadAndCacheDoesNotCallSeerr()
    {
        TaskCompletionSource release = new(TaskCreationOptions.RunContinuationsAsynchronously);
        TaskCompletionSource entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        int calls = 0;
        using Handler handler = new(async (request, token) =>
        {
            Assert.Equal("/api/v1/request/count", request.RequestUri!.AbsolutePath);
            Assert.Equal("key", request.Headers.GetValues("X-Api-Key").Single());
            Interlocked.Increment(ref calls);
            entered.SetResult();
            await release.Task.WaitAsync(token);
            return Json(new { pending = 3, approved = 21 });
        });
        RequestCountService counts = Counts(new Settings(), handler, new());
        Task<RequestCountSnapshot> first = counts.GetAsync(true, default);
        await entered.Task.WaitAsync(TimeSpan.FromSeconds(5));
        Task<RequestCountSnapshot> second = counts.GetAsync(true, default);
        release.SetResult();
        Assert.Equal(3, (await first).Pending);
        Assert.Equal(await first, await second);
        Assert.Equal(await first, await counts.GetAsync(false, default));
        Assert.Equal(1, calls);
    }

    [Fact]
    public async Task OutageKeepsLastCountAndInstanceChangeDiscardsIt()
    {
        bool fail = false;
        using Handler handler = new((_, _) => fail
            ? Task.FromException<HttpResponseMessage>(new HttpRequestException())
            : Task.FromResult(Json(new { pending = 8 })));
        Settings settings = new();
        RequestUpdateSignals signals = new();
        RequestCountService counts = Counts(settings, handler, signals);
        Assert.Equal(8, (await counts.GetAsync(true, default)).Pending);
        fail = true;
        RequestCountSnapshot stale = await counts.GetAsync(true, default);
        Assert.Equal(8, stale.Pending);
        Assert.Equal("unreachable", stale.Status);
        settings.Value.Seerr!.BaseUrl = "http://other";
        signals.SettingsChanged();
        Assert.Null((await counts.GetAsync(true, default)).Pending);
        settings.Value.Seerr = null;
        signals.SettingsChanged();
        Assert.Equal("notConfigured", (await counts.GetAsync(true, default)).Status);
    }

    [Fact]
    public async Task SignalWhoseConsumerSharesAnOlderHttpReadForcesAFollowUpRead()
    {
        TaskCompletionSource entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        TaskCompletionSource release = new(TaskCreationOptions.RunContinuationsAsynchronously);
        int calls = 0;
        using Handler handler = new(async (_, token) =>
        {
            int call = Interlocked.Increment(ref calls);
            if (call == 1) { entered.SetResult(); await release.Task.WaitAsync(token); }
            return Json(new { pending = call });
        });
        RequestUpdateSignals signals = new();
        var counts = Counts(new(), handler, signals);
        Task<RequestCountSnapshot> original = counts.GetAsync(true, default);
        await entered.Task.WaitAsync(TimeSpan.FromSeconds(5));
        signals.Request();
        Assert.True(signals.Reader.TryRead(out _));
        Task<RequestCountSnapshot> consumer = counts.GetAsync(true, default);
        release.SetResult();
        await original;
        Assert.Equal(2, (await consumer).Pending);
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task InstanceChangeDuringReadDiscardsOldResultAndSignalRemainsQueued()
    {
        TaskCompletionSource entered = new(TaskCreationOptions.RunContinuationsAsynchronously);
        TaskCompletionSource release = new(TaskCreationOptions.RunContinuationsAsynchronously);
        int calls = 0;
        using Handler handler = new(async (_, token) =>
        {
            if (Interlocked.Increment(ref calls) == 1) { entered.SetResult(); await release.Task.WaitAsync(token); return Json(new { pending = 99 }); }
            return Json(new { pending = 2 });
        });
        Settings settings = new();
        RequestUpdateSignals signals = new();
        RequestCountService counts = Counts(settings, handler, signals);
        Task<RequestCountSnapshot> read = counts.GetAsync(true, default);
        await entered.Task.WaitAsync(TimeSpan.FromSeconds(5));
        settings.Value.Seerr = new() { Id = "new", BaseUrl = "http://new", ApiKey = "new" };
        signals.SettingsChanged();
        release.SetResult();
        Assert.Equal(2, (await read).Pending);
        Assert.True(signals.Reader.TryRead(out _));
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task CountNeutralChangesStillPublishAndSlowSubscribersReceiveLatestRevision()
    {
        using Handler handler = new((_, _) => Task.FromResult(Json(new { pending = 1 })));
        RequestCountService counts = Counts(new(), handler, new());
        using var subscription = counts.Subscribe();
        counts.Publish(await counts.GetAsync(true, default));
        var latest = await counts.GetAsync(true, default);
        counts.Publish(latest);
        Assert.Equal(latest, await subscription.Reader.ReadAsync());
        Assert.Equal(2, latest.Revision);
    }

    [Fact]
    public async Task CheckValidatesStoredSeerrPayloadAndMaskBeforeAddingTheChallenge()
    {
        Settings settings = new();
        var instance = settings.Value.Seerr!;
        instance.WebhookSecret = ArrWebhookCredentials.CreateToken();
        instance.WebhookCallbackUrl = "http://app/api/seerr/events";
        var options = new JsonObject
        {
            ["webhookUrl"] = instance.WebhookCallbackUrl, ["authHeader"] = instance.WebhookSecret,
            ["jsonPayload"] = SeerrWebhookService.Payload
        };
        var remote = new JsonObject { ["enabled"] = true, ["types"] = SeerrWebhookService.EventMask ^ (2 | 256), ["options"] = options };
        using Handler handler = new((request, _) =>
        {
            Assert.Equal(HttpMethod.Get, request.Method);
            return Task.FromResult(request.RequestUri!.AbsolutePath == "/api/v1/status" ? Json(new { version = "3.5.2" }) : Json(remote));
        });
        SeerrWebhookService webhook = new(settings, new(new HttpClient(handler)), new(), handler.Operations, handler.Issues.Check);
        async Task ExpectMismatch(string detail)
        {
            await webhook.CheckAsync(default);
            Assert.Equal(WebhookIssueReason.ConfigurationMismatch, Assert.Single(handler.Issues.Items).Reason);
            Assert.Equal(detail, Assert.Single(handler.Issues.Items).Detail);
            Assert.False((await webhook.GetAsync(default)).Configured);
            Assert.Equal(0, handler.Tests);
        }

        await ExpectMismatch("EnableEvent:MEDIA_PENDING,DisableEvent:ISSUE_CREATED");
        remote["types"] = SeerrWebhookService.EventMask | 8192;
        await ExpectMismatch("ExtraEvents");
        remote["types"] = SeerrWebhookService.EventMask;
        options["webhookUrl"] = "http://other";
        await ExpectMismatch("CallbackUrl");
        options["webhookUrl"] = instance.WebhookCallbackUrl;
        options["authHeader"] = "foreign";
        await ExpectMismatch("Authentication");
        options["authHeader"] = instance.WebhookSecret;
        options.Remove("jsonPayload");
        await ExpectMismatch("Payload");
        options["jsonPayload"] = "invalid";
        await ExpectMismatch("Payload");
        options["jsonPayload"] = "{}";
        await ExpectMismatch("Payload");

        options["jsonPayload"] = "  " + SeerrWebhookService.Payload;
        await webhook.CheckAsync(default);
        Assert.Empty(handler.Issues.Items);
        options["jsonPayload"] = JsonNode.Parse(SeerrWebhookService.Payload);
        await webhook.CheckAsync(default);
        Assert.Equal(2, handler.Tests);
        Assert.Empty(handler.Issues.Items);
    }

    [Fact]
    public async Task ConfigureUsesPostPlainJsonStringMaskAndPreservesForeignFields()
    {
        Settings settings = new();
        JsonObject remote = JsonNode.Parse("""{"enabled":true,"types":2,"extra":42,"options":{"webhookUrl":"http://foreign","authHeader":"old","other":true}}""")!.AsObject();
        List<HttpMethod> methods = [];
        using Handler handler = new(async (request, token) =>
        {
            if (request.RequestUri!.AbsolutePath == "/api/v1/status") return Json(new { version = "3.5.2" });
            Assert.Equal("/api/v1/settings/notifications/webhook", request.RequestUri!.AbsolutePath);
            methods.Add(request.Method);
            if (request.Method == HttpMethod.Post)
            {
                remote = (await request.Content!.ReadFromJsonAsync<JsonObject>(token))!;
                Assert.Equal(4318, remote["types"]!.GetValue<int>());
                Assert.Equal(SeerrWebhookService.Payload, remote["options"]!["jsonPayload"]!.GetValue<string>());
                Assert.Equal(42, remote["extra"]!.GetValue<int>());
                Assert.True(remote["options"]!["other"]!.GetValue<bool>());
            }
            return Json(remote);
        });
        SeerrWebhookService webhook = new(settings, new(new HttpClient(handler)), new(), handler.Operations, handler.Issues.Check);
        Assert.True((await webhook.GetAsync(default)).ForeignConfiguration);
        var result = await webhook.ConfigureAsync("http://app:8080/api/seerr/events", default);
        Assert.True(result.Configured);
        Assert.False(result.ForeignConfiguration);
        Assert.Equal([HttpMethod.Get, HttpMethod.Get, HttpMethod.Post, HttpMethod.Get], methods);
        Assert.Equal(43, settings.Value.Seerr!.WebhookSecret!.Length);
        Assert.Equal(1, handler.Tests);
        Assert.Equal(result.CallbackUrl, handler.TestedUrl);
        methods.Clear();
        await webhook.ConfigureAsync("http://app:8080/api/seerr/events", default);
        Assert.Equal([HttpMethod.Get], methods);
        Assert.Equal(2, handler.Tests);
        handler.RejectTest = true;
        const string changed = "https://proxy/app/api/seerr/events";
        var failure = await Assert.ThrowsAsync<ApiProblemException>(() => webhook.ConfigureAsync(changed, default));
        Assert.Equal(502, failure.StatusCode);
        Assert.Contains("HTTP 400", failure.Detail);
        Assert.Contains("POST /api/seerr/events", failure.Detail);
        Assert.DoesNotContain(settings.Value.Seerr.WebhookSecret!, failure.Detail);
        Assert.Equal(changed, handler.TestedUrl);
        Assert.Equal(result.CallbackUrl, settings.Value.Seerr.WebhookCallbackUrl);
        handler.RejectTest = false;
        Assert.True((await webhook.ConfigureAsync(changed, default)).Configured);
        Assert.Equal(changed, remote["options"]!["webhookUrl"]!.GetValue<string>());
        Assert.Equal(4, handler.Tests);
        methods.Clear();
        remote["enabled"] = false;
        Assert.False((await webhook.GetAsync(default)).Configured);
        await webhook.CheckAsync(default);
        Assert.Equal(WebhookIssueReason.WebhookMissing, Assert.Single(handler.Issues.Items).Reason);
        Assert.Equal(4, handler.Tests);
        remote["enabled"] = true;
        handler.RejectTest = true;
        await webhook.CheckAsync(default);
        Assert.Equal(WebhookIssueReason.RequestRejected, Assert.Single(handler.Issues.Items).Reason);
        handler.RejectTest = false;
        handler.TestException = new HttpRequestException("sensitive");
        await webhook.CheckAsync(default);
        Assert.Equal(WebhookIssueReason.InstanceUnreachable, Assert.Single(handler.Issues.Items).Reason);
        handler.TestException = null;
        handler.SuppressReceipt = true;
        await webhook.CheckAsync(default);
        Assert.Equal(WebhookIssueReason.CallbackNotReceived, Assert.Single(handler.Issues.Items).Reason);
        handler.SuppressReceipt = false;
        await webhook.CheckAsync(default);
        Assert.Empty(handler.Issues.Items);
        Assert.DoesNotContain(HttpMethod.Post, methods);
    }

    [Theory]
    [InlineData(true, 504)]
    [InlineData(false, 502)]
    public async Task WebhookTestDistinguishesTimeoutFromUnreachableSeerr(bool timeout, int expected)
    {
        Settings settings = new();
        using Handler handler = new((request, _) => Task.FromResult(Json(
            request.RequestUri!.AbsolutePath == "/api/v1/status" ? new { version = "3.5.2" } : (object)new { enabled = false })));
        handler.TestException = timeout ? new TaskCanceledException() : new HttpRequestException("private upstream error");
        SeerrWebhookService webhook = new(settings, new(new HttpClient(handler)), new(), handler.Operations, handler.Issues.Check);
        var failure = await Assert.ThrowsAsync<ApiProblemException>(() => webhook.ConfigureAsync("https://proxy/api/seerr/events", default));
        Assert.Equal(expected, failure.StatusCode);
        Assert.DoesNotContain("private upstream error", failure.Detail);
        Assert.Null(settings.Value.Seerr!.WebhookCallbackUrl);
    }

    [Fact]
    public async Task DisableNeverWritesForeignConfigurationAndKeepsLastModeOnReadFailure()
    {
        Settings settings = new();
        settings.Value.Seerr!.WebhookConfigured = true;
        settings.Value.Seerr.WebhookSecret = ArrWebhookCredentials.CreateToken();
        settings.Value.Seerr.WebhookCallbackUrl = "http://app/api/seerr/events";
        bool fail = true;
        using Handler handler = new((request, _) =>
        {
            Assert.Equal(HttpMethod.Get, request.Method);
            return fail ? Task.FromException<HttpResponseMessage>(new HttpRequestException())
                : Task.FromResult(Json(new { enabled = true, types = 4318, options = new { webhookUrl = "http://foreign", authHeader = "foreign" } }));
        });
        SeerrWebhookService webhook = new(settings, new(new HttpClient(handler)), new(), handler.Operations, handler.Issues.Check);
        var unreachable = await webhook.GetAsync(default);
        Assert.True(unreachable.Configured);
        Assert.False(unreachable.Reachable);
        fail = false;
        await webhook.DeleteAsync(default);
        Assert.False(settings.Value.Seerr.WebhookConfigured);
    }

    [Theory]
    [InlineData("3.5.2", true)]
    [InlineData("3.5.2", false)]
    [InlineData("3.0.1", true)]
    [InlineData("3.0.1", false)]
    public async Task RemovalClearsOwnedUrlAndAuthHeaderAndLocalCredentials(string version, bool enabled)
    {
        Settings settings = new();
        string secret = ArrWebhookCredentials.CreateToken();
        var instance = settings.Value.Seerr!;
        instance.WebhookSecret = secret;
        instance.WebhookCallbackUrl = "http://app/api/seerr/events";
        instance.WebhookConfigured = enabled;
        JsonObject remote = new()
        {
            ["enabled"] = enabled,
            ["types"] = SeerrWebhookService.EventMask,
            ["extra"] = 42,
            ["options"] = new JsonObject
            {
                ["webhookUrl"] = instance.WebhookCallbackUrl,
                ["authHeader"] = secret,
                ["jsonPayload"] = SeerrWebhookService.Payload,
                ["other"] = true
            }
        };
        int writes = 0;
        using Handler handler = new(async (request, token) =>
        {
            if (request.RequestUri!.AbsolutePath == "/api/v1/status") return Json(new { version });
            if (request.Method == HttpMethod.Post)
            {
                writes++;
                remote = (await request.Content!.ReadFromJsonAsync<JsonObject>(token))!;
                // Emulate the legacy GET decoding, as in the setup compatibility test.
                if (version == "3.0.1")
                    remote["options"]!["jsonPayload"] = JsonSerializer.Deserialize<string>(remote["options"]!["jsonPayload"]!.GetValue<string>());
            }
            return Json(remote);
        });
        RequestUpdateSignals signals = new();
        SeerrWebhookService webhook = new(settings, new(new HttpClient(handler)), signals, handler.Operations, handler.Issues.Check);
        await webhook.DeleteAsync(default);
        Assert.Equal(1, writes);
        Assert.False(remote["enabled"]!.GetValue<bool>());
        Assert.Equal(string.Empty, remote["options"]!["webhookUrl"]!.GetValue<string>());
        Assert.Equal(string.Empty, remote["options"]!["authHeader"]!.GetValue<string>());
        var restoredPayload = JsonNode.Parse(remote["options"]!["jsonPayload"]!.GetValue<string>())!.AsObject();
        Assert.Equal("{{notification_type}}", restoredPayload["notification_type"]!.GetValue<string>());
        Assert.Equal("{{subject}}", restoredPayload["subject"]!.GetValue<string>());
        Assert.Equal("{{media_tmdbid}}", restoredPayload["{{media}}"]!["tmdbId"]!.GetValue<string>());
        Assert.Equal("{{requestedBy_email}}", restoredPayload["{{request}}"]!["requestedBy_email"]!.GetValue<string>());
        Assert.Equal("{{issue_type}}", restoredPayload["{{issue}}"]!["issue_type"]!.GetValue<string>());
        Assert.Equal("{{comment_message}}", restoredPayload["{{comment}}"]!["comment_message"]!.GetValue<string>());
        Assert.Empty(restoredPayload["{{extra}}"]!.AsArray());
        Assert.Equal(42, remote["extra"]!.GetValue<int>());
        Assert.True(remote["options"]!["other"]!.GetValue<bool>());
        Assert.Null(settings.Value.Seerr!.WebhookSecret);
        Assert.Null(settings.Value.Seerr.WebhookCallbackUrl);
        Assert.False(settings.Value.Seerr.WebhookConfigured);
        Assert.True(signals.NeedsConfigurationCheck);
        Assert.True(signals.Reader.TryRead(out _));
        Assert.False((await webhook.GetAsync(default)).Configured);
        // Repeating removal is harmless, even after the ownership credentials have been cleared.
        await webhook.DeleteAsync(default);
        Assert.Equal(1, writes);
    }

    [Theory]
    [InlineData("webhookUrl")]
    [InlineData("authHeader")]
    [InlineData("enabled")]
    [InlineData("jsonPayload")]
    public async Task RemovalRequiresConfirmationBeforeDiscardingOwnership(string retainedField)
    {
        Settings settings = new();
        string secret = ArrWebhookCredentials.CreateToken();
        settings.Value.Seerr!.WebhookSecret = secret;
        settings.Value.Seerr.WebhookCallbackUrl = "http://app/api/seerr/events";
        settings.Value.Seerr.WebhookConfigured = true;
        JsonObject remote = new()
        {
            ["enabled"] = true,
            ["types"] = SeerrWebhookService.EventMask,
            ["options"] = new JsonObject
            {
                ["webhookUrl"] = settings.Value.Seerr.WebhookCallbackUrl,
                ["authHeader"] = secret,
                ["jsonPayload"] = SeerrWebhookService.Payload
            }
        };
        using Handler handler = new(async (request, token) =>
        {
            if (request.RequestUri!.AbsolutePath == "/api/v1/status") return Json(new { version = "3.5.2" });
            if (request.Method == HttpMethod.Post)
            {
                remote = (await request.Content!.ReadFromJsonAsync<JsonObject>(token))!;
                if (retainedField == "enabled") remote["enabled"] = true;
                else if (retainedField == "jsonPayload") remote["options"]!["jsonPayload"] = SeerrWebhookService.Payload;
                else remote["options"]![retainedField] = retainedField == "webhookUrl" ? settings.Value.Seerr.WebhookCallbackUrl : secret;
            }
            return Json(remote);
        });
        SeerrWebhookService webhook = new(settings, new(new HttpClient(handler)), new(), handler.Operations, handler.Issues.Check);
        ApiProblemException error = await Assert.ThrowsAsync<ApiProblemException>(() => webhook.DeleteAsync(default));
        Assert.Equal(502, error.StatusCode);
        Assert.Equal(secret, settings.Value.Seerr.WebhookSecret);
        Assert.Equal("http://app/api/seerr/events", settings.Value.Seerr.WebhookCallbackUrl);
        Assert.True(settings.Value.Seerr.WebhookConfigured);
    }

    [Fact]
    public void HttpSerializerHidesSecretWhileSettingsSerializationRetainsIt()
    {
        SeerrInstanceSettings instance = new() { WebhookSecret = "do-not-expose" };
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            TypeInfoResolver = new System.Text.Json.Serialization.Metadata.DefaultJsonTypeInfoResolver
            { Modifiers = { SeerrWebhookCredentials.HideSecret } }
        };
        Assert.DoesNotContain("do-not-expose", JsonSerializer.Serialize(instance, options));
        Assert.Contains("do-not-expose", JsonSerializer.Serialize(instance));
    }

    [Theory]
    [InlineData("missing", false)]
    [InlineData("foreign", false)]
    [InlineData("owned", true)]
    public async Task StatusReportsRemoteOwnershipInsteadOfAnOldStoredCallback(string remoteState, bool exists)
    {
        Settings settings = new();
        settings.Value.Seerr!.WebhookSecret = ArrWebhookCredentials.CreateToken();
        settings.Value.Seerr.WebhookCallbackUrl = "http://app/api/seerr/events";
        JsonObject remote = new()
        {
            ["enabled"] = false,
            ["types"] = SeerrWebhookService.EventMask,
            ["options"] = new JsonObject
            {
                ["webhookUrl"] = remoteState == "missing" ? "" : settings.Value.Seerr.WebhookCallbackUrl,
                ["authHeader"] = remoteState == "owned" ? settings.Value.Seerr.WebhookSecret : "foreign",
                ["jsonPayload"] = SeerrWebhookService.Payload
            }
        };
        using Handler handler = new((_, _) => Task.FromResult(Json(remote)));
        SeerrWebhookService webhook = new(settings, new(new HttpClient(handler)), new(), handler.Operations, handler.Issues.Check);
        var status = await webhook.GetAsync(default);
        Assert.False(status.Configured);
        Assert.Equal(exists, status.HasWebhook);
        Assert.Equal("http://app/api/seerr/events", status.CallbackUrl);
        Assert.True(status.Reachable);
    }

    private static RequestCountService Counts(Settings settings, Handler handler, RequestUpdateSignals signals) =>
        new(settings, new(new HttpClient(handler)), TimeProvider.System, signals, new Lifetime());
    private static HttpResponseMessage Json<T>(T value) => new(HttpStatusCode.OK) { Content = JsonContent.Create(value) };
    private sealed class Handler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        public TestWebhookIssues Issues { get; } = new();
        public ArrWebhookOperations Operations { get; } = new();
        public int Tests { get; private set; }
        public string? TestedUrl { get; private set; }
        public bool SuppressReceipt { get; set; }
        public bool RejectTest { get; set; }
        public Exception? TestException { get; set; }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (request.RequestUri!.AbsolutePath != "/api/v1/settings/notifications/webhook/test")
                return await send(request, cancellationToken);
            Assert.Equal(HttpMethod.Post, request.Method);
            var body = await request.Content!.ReadFromJsonAsync<JsonObject>(cancellationToken);
            var options = body!["options"]!;
            TestedUrl = options["webhookUrl"]!.GetValue<string>();
            Assert.Equal(43, options["authHeader"]!.GetValue<string>().Length);
            var payload = JsonNode.Parse(options["jsonPayload"]!.GetValue<string>())!;
            if (payload is JsonValue) payload = JsonNode.Parse(payload.GetValue<string>())!;
            Assert.Equal("{{notification_type}}", payload["notification_type"]!.GetValue<string>());
            Tests++;
            if (TestException is not null) throw TestException;
            if (RejectTest) return new(HttpStatusCode.BadRequest);
            if (!SuppressReceipt) Operations.Confirm(ArrApplicationKind.Seerr, "one", payload["verification"]!.GetValue<string>());
            return new(HttpStatusCode.NoContent);
        }
    }
    private sealed class Lifetime : IHostApplicationLifetime
    {
        public CancellationToken ApplicationStarted => default;
        public CancellationToken ApplicationStopping => default;
        public CancellationToken ApplicationStopped => default;
        public void StopApplication() { }
    }
    private sealed class Settings : ISettingsService
    {
        public AppSettings Value { get; set; } = new() { Seerr = new() { Id = "one", BaseUrl = "http://seerr", ApiKey = "key" } };
        public Task<AppSettings> GetAsync(CancellationToken token) => Task.FromResult(JsonSerializer.Deserialize<AppSettings>(JsonSerializer.Serialize(Value))!);
        public Task<AppSettings> SaveAsync(AppSettings value, CancellationToken token) { Value = value; return Task.FromResult(value); }
    }

    private static async Task Until(Func<bool> condition)
    {
        using CancellationTokenSource deadline = new(TimeSpan.FromSeconds(5));
        while (!condition()) await Task.Delay(10, deadline.Token);
    }

    // Debounce uses real short delays; only the 60-second polling deadline is manually advanced.
    private sealed class IntervalClock : TimeProvider
    {
        private readonly Lock gate = new();
        private readonly HashSet<Interval> intervals = [];
        public bool HasInterval { get { lock (gate) return intervals.Count > 0; } }
        public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
        {
            if (dueTime != TimeSpan.FromSeconds(60)) return System.CreateTimer(callback, state, dueTime, period);
            Interval interval = new(this, callback, state);
            lock (gate) intervals.Add(interval);
            return interval;
        }
        public void Tick()
        {
            Interval[] ready;
            lock (gate) { ready = [.. intervals]; intervals.Clear(); }
            foreach (Interval interval in ready) interval.Fire();
        }
        private sealed class Interval(IntervalClock owner, TimerCallback callback, object? state) : ITimer
        {
            private int disposed;
            public bool Change(TimeSpan dueTime, TimeSpan period) => false;
            public void Fire() { if (Interlocked.Exchange(ref disposed, 1) == 0) callback(state); }
            public void Dispose() { Interlocked.Exchange(ref disposed, 1); lock (owner.gate) owner.intervals.Remove(this); }
            public ValueTask DisposeAsync() { Dispose(); return ValueTask.CompletedTask; }
        }
    }
}
