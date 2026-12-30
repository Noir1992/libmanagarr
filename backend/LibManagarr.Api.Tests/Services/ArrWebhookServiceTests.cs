using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Tests.Services;

public sealed class ArrWebhookServiceTests
{
    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task SetupIsIdempotentVerifiesAuthenticatedReceiptAndPreservesRenamedAgent(ArrApplicationKind kind)
    {
        Harness h = new(kind);
        ArrWebhookStatus first = await h.Service.ConfigureAsync(kind, "instance", new("http://app/base/"), default);
        Assert.True(first.Configured);
        Assert.Single(h.Remote.Agents);
        Assert.False(h.Remote.Agents[0]["onApplicationUpdate"]!.GetValue<bool>());
        Assert.Equal("http://app/base/api/integrations/arr-events/instance", first.CallbackUrl);
        Assert.True(h.Remote.TokenPersistedBeforeCreate);
        string? token = h.Settings.Value.SonarrInstances.Concat(h.Settings.Value.RadarrInstances).Single().WebhookToken;
        Assert.Equal(43, token!.Length);
        h.Remote.Agents[0]["name"] = "Renamed by operator";
        h.Remote.Agents[0]["onApplicationUpdate"] = true;

        ArrWebhookStatus second = await h.Service.ConfigureAsync(kind, "instance", new("http://new-app/base"), default);
        Assert.True(second.Configured);
        Assert.Single(h.Remote.Agents);
        Assert.Equal(first.AgentId, second.AgentId);
        Assert.False(h.Remote.Agents[0]["onApplicationUpdate"]!.GetValue<bool>());
        Assert.Equal("Renamed by operator", second.AgentName);
        Assert.Equal(token, h.Settings.Value.SonarrInstances.Concat(h.Settings.Value.RadarrInstances).Single().WebhookToken);
        Assert.Equal(2, h.Remote.VerifiedTests);
        Assert.Equal(1, h.Remote.Creates);
        Assert.Equal(1, h.Remote.Updates);
        Assert.Contains("onGrab", second.EventNames);
        Assert.DoesNotContain("onHealthIssue", second.EventNames);
        Assert.DoesNotContain("onApplicationUpdate", second.EventNames);
    }


    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task ExistingWebhookIsTestedWithoutRewritingItAfterPortChange(ArrApplicationKind kind)
    {
        Harness h = new(kind);
        await h.Service.ConfigureAsync(kind, "instance", new("http://app"), default);
        var instance = h.Settings.Value.SonarrInstances.Concat(h.Settings.Value.RadarrInstances).Single();
        var edit = new ArrInstanceSettings { Id = instance.Id, BaseUrl = "http://arr.invalid:8888/proxy" };
        ArrWebhookCredentials.Preserve(edit, [instance]);
        Assert.Equal(instance.WebhookToken, edit.WebhookToken);
        instance.BaseUrl = edit.BaseUrl;
        Assert.True((await h.Service.ConfigureAsync(kind, "instance", new("http://app"), default)).Configured);
        Assert.Equal(2, h.Remote.VerifiedTests);
        Assert.Equal(1, h.Remote.Creates);
        Assert.Equal(0, h.Remote.Updates);
        h.Remote.FailTests = true;
        await Assert.ThrowsAsync<ApiProblemException>(() => h.Service.ConfigureAsync(kind, "instance", new("http://app"), default));
        Assert.Equal(0, h.Remote.Updates);
    }

    [Fact]
    public async Task DuplicateConsolidationRequiresExplicitConsentAndLeavesForeignAgentsAlone()
    {
        Harness h = new(ArrApplicationKind.Sonarr);
        await h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app"), default);
        JsonObject duplicate = (JsonObject)h.Remote.Agents[0].DeepClone();
        duplicate["id"] = 2;
        h.Remote.Agents.Add(duplicate);
        JsonObject foreign = (JsonObject)duplicate.DeepClone();
        foreign["id"] = 99;
        foreign["fields"]![0]!["value"] = "http://other/app";
        h.Remote.Agents.Add(foreign);
        ApiProblemException error = await Assert.ThrowsAsync<ApiProblemException>(() => h.Service.ConfigureAsync(
            ArrApplicationKind.Sonarr, "instance", new("http://app"), default));
        Assert.Equal(409, error.StatusCode);
        Assert.Equal(3, h.Remote.Agents.Count);

        Assert.True((await h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app", true), default)).Configured);
        Assert.Equal([1, 99], h.Remote.Agents.Select(value => value["id"]!.GetValue<int>()).Order());
    }

    [Fact]
    public async Task FailureRetainsPendingTokenAndRetryDoesNotCreateAnotherAgent()
    {
        Harness h = new(ArrApplicationKind.Sonarr);
        h.Remote.FailTests = true;
        await Assert.ThrowsAsync<ApiProblemException>(() => h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app"), default));
        Assert.Single(h.Remote.Agents);
        Assert.NotNull(h.Settings.Value.SonarrInstances[0].WebhookToken);
        Assert.Null(h.Settings.Value.SonarrInstances[0].WebhookVerifiedAt);
        Assert.False((await h.Service.GetAsync(ArrApplicationKind.Sonarr, "instance", null, default)).Configured);
        h.Remote.FailTests = false;
        Assert.True((await h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app"), default)).Configured);
        Assert.Equal(1, h.Remote.Creates);
    }

    [Fact]
    public async Task DeleteFailureRetainsIdentityAndUnreachableStatusDoesNotPretendAbsence()
    {
        Harness h = new(ArrApplicationKind.Sonarr);
        await h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app"), default);
        string? secret = h.Settings.Value.SonarrInstances[0].WebhookToken;
        h.Remote.Unreachable = true;
        ArrWebhookStatus status = await h.Service.GetAsync(ArrApplicationKind.Sonarr, "instance", null, default);
        Assert.False(status.Reachable);
        Assert.True(status.HasStoredIdentity);
        await Assert.ThrowsAsync<ApiProblemException>(() => h.Service.DeleteAsync(ArrApplicationKind.Sonarr, "instance", default));
        Assert.Equal(secret, h.Settings.Value.SonarrInstances[0].WebhookToken);
        h.Remote.Unreachable = false;
        await h.Service.DeleteAsync(ArrApplicationKind.Sonarr, "instance", default);
        Assert.Empty(h.Remote.Agents);
        Assert.Null(h.Settings.Value.SonarrInstances[0].WebhookToken);
        Assert.Null(h.Settings.Value.SonarrInstances[0].WebhookCallbackUrl);
        Assert.Null(h.Settings.Value.SonarrInstances[0].WebhookVerifiedAt);
    }

    [Fact]
    public async Task AChangedBrowserOriginAfterRestoreRequiresVerificationEvenWithAnInternalCallback()
    {
        Harness h = new(ArrApplicationKind.Sonarr);
        await h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app:8080", false, "http://localhost:18080"), default);
        Assert.True((await h.Service.GetAsync(ArrApplicationKind.Sonarr, "instance", null, default, "http://localhost:18080")).Configured);
        ArrWebhookStatus moved = await h.Service.GetAsync(ArrApplicationKind.Sonarr, "instance", null, default, "http://localhost:28080");
        Assert.False(moved.Configured);
        Assert.False(moved.CallbackMatches);
        Assert.Equal("http://app:8080/api/integrations/arr-events/instance", moved.CallbackUrl);
        Assert.Equal(1, h.Remote.Creates);
    }

    [Fact]
    public async Task ArrAcceptingTestWithoutAuthenticatedReceiptDoesNotMarkSetupVerified()
    {
        Harness h = new(ArrApplicationKind.Sonarr);
        h.Remote.SuppressReceipt = true;
        ApiProblemException error = await Assert.ThrowsAsync<ApiProblemException>(() => h.Service.ConfigureAsync(
            ArrApplicationKind.Sonarr, "instance", new("http://app"), default));
        Assert.Equal(502, error.StatusCode);
        Assert.Single(h.Remote.Agents);
        Assert.NotNull(h.Settings.Value.SonarrInstances[0].WebhookToken);
        Assert.Null(h.Settings.Value.SonarrInstances[0].WebhookVerifiedAt);
        Assert.False((await h.Service.GetAsync(ArrApplicationKind.Sonarr, "instance", null, default)).Configured);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task CheckDetectsConfigurationChangesBeforeSendingATest(ArrApplicationKind kind)
    {
        Harness h = new(kind);
        await h.Service.ConfigureAsync(kind, "instance", new("http://app"), default);
        var original = h.Remote.Agents.Single();
        async Task ExpectMismatch(string detail, Action<JsonObject> change)
        {
            var agent = original.DeepClone().AsObject();
            change(agent);
            h.Remote.Agents[0] = agent;
            await h.Service.CheckAsync(kind, "instance", default);
            Assert.Equal(WebhookIssueReason.ConfigurationMismatch, Assert.Single(h.Issues.Items).Reason);
            Assert.Equal(detail, Assert.Single(h.Issues.Items).Detail);
            Assert.False((await h.Service.GetAsync(kind, "instance", null, default)).Configured);
        }

        await ExpectMismatch("CallbackUrl", agent => agent["fields"]![0]!["value"] = "http://other");
        await ExpectMismatch("Method", agent => agent["fields"]![1]!["value"] = 2);
        await ExpectMismatch("Authentication", agent => agent["fields"]![2]!["value"]![0]!["value"] = "foreign");
        await ExpectMismatch("Headers", agent => agent["fields"]![2]!["value"]!.AsArray().Add(new JsonObject()));
        await ExpectMismatch("EnableEvent:onDownload", agent => agent["onDownload"] = false);
        await ExpectMismatch("DisableEvent:onHealthIssue", agent => agent["onHealthIssue"] = true);
        await ExpectMismatch("EnableEvent:onGrab", agent => agent.Remove("onGrab"));
        await ExpectMismatch("Tags", agent => agent["tags"] = new JsonArray(1));
        await ExpectMismatch("Method,EnableEvent:onGrab", agent =>
        {
            agent["fields"]![1]!["value"] = 2;
            agent["onGrab"] = false;
        });
        await ExpectMismatch("ExtraEvents", agent => agent["onUnknownSensitiveName"] = true);
        await ExpectMismatch("Conflict", agent =>
        {
            var foreign = agent.DeepClone();
            foreign["id"] = 2;
            foreign["fields"]![2]!["value"]![0]!["value"] = "foreign";
            h.Remote.Agents.Add(foreign.AsObject());
        });
        h.Remote.Agents.RemoveAt(1);
        await ExpectMismatch("Duplicate", agent =>
        {
            var duplicate = agent.DeepClone();
            duplicate["id"] = 2;
            h.Remote.Agents.Add(duplicate.AsObject());
        });
        Assert.Equal(1, h.Remote.VerifiedTests);
        Assert.Equal(0, h.Remote.Updates);
        Assert.Equal(0, h.Remote.Deletes);

        h.Remote.Agents.RemoveAt(1);
        h.Remote.Agents[0]["name"] = "Renamed";
        h.Remote.Agents[0]["supportsOnUpgrade"] = false;
        h.Remote.Agents[0]["onUpgrade"] = false;
        await h.Service.CheckAsync(kind, "instance", default);
        Assert.Equal(2, h.Remote.VerifiedTests);
        Assert.Empty(h.Issues.Items);
    }

    [Fact]
    public async Task StatusDetectsManualMethodAndEventChangesWithoutWritingAnything()
    {
        Harness h = new(ArrApplicationKind.Sonarr);
        await h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app"), default);
        h.Remote.Agents[0]["fields"]![1]!["value"] = 2;
        Assert.False((await h.Service.GetAsync(ArrApplicationKind.Sonarr, "instance", null, default)).Configured);
        h.Remote.Agents[0]["fields"]![1]!["value"] = 1;
        h.Remote.Agents[0]["onGrab"] = false;
        Assert.False((await h.Service.GetAsync(ArrApplicationKind.Sonarr, "instance", null, default)).Configured);
        Assert.Equal(1, h.Remote.Creates);
        Assert.Equal(0, h.Remote.Updates);
    }

    [Fact]
    public async Task MatchingUrlWithDifferentSecretIsNeverTakenOverOrDeleted()
    {
        Harness h = new(ArrApplicationKind.Sonarr);
        await h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app"), default);
        h.Remote.Agents[0]["fields"]![2]!["value"]![0]!["value"] = "foreign-secret";
        ArrWebhookStatus status = await h.Service.GetAsync(ArrApplicationKind.Sonarr, "instance", null, default);
        Assert.True(status.OwnershipConflict);
        Assert.False(status.Configured);
        await Assert.ThrowsAsync<ApiProblemException>(() => h.Service.ConfigureAsync(ArrApplicationKind.Sonarr, "instance", new("http://app"), default));
        await h.Service.DeleteAsync(ArrApplicationKind.Sonarr, "instance", default);
        Assert.Single(h.Remote.Agents);
        Assert.Equal(0, h.Remote.Deletes);
    }

    [Fact]
    public async Task AlreadyMissingWebhookOnlyRequiresOneLookupAndClearsLocalState()
    {
        Harness h = new(ArrApplicationKind.Radarr);
        await h.Service.ConfigureAsync(ArrApplicationKind.Radarr, "instance", new("http://app"), default);
        h.Remote.Agents.Clear();
        int reads = h.Remote.Reads;

        await h.Service.DeleteAsync(ArrApplicationKind.Radarr, "instance", default);

        Assert.Equal(reads + 1, h.Remote.Reads);
        Assert.Equal(0, h.Remote.Deletes);
        Assert.Null(h.Settings.Value.RadarrInstances[0].WebhookVerifiedAt);
        Assert.Null(h.Settings.Value.RadarrInstances[0].WebhookToken);
    }

    [Theory]
    [InlineData("file:///tmp/app")]
    [InlineData("http://user:password@app")]
    [InlineData("http://app/?token=secret")]
    [InlineData("http://app/#fragment")]
    [InlineData("app")]
    public void CallbackValidationRejectsInvalidAddresses(string value) =>
        Assert.Equal(400, Assert.Throws<ApiProblemException>(() => ArrWebhookService.CallbackUrl(value, "id")).StatusCode);

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr)]
    [InlineData(ArrApplicationKind.Radarr)]
    public async Task CheckReportsFailuresWithoutEditingAndClearsAfterRecovery(ArrApplicationKind kind)
    {
        Harness h = new(kind);
        await h.Service.ConfigureAsync(kind, "instance", new("http://app"), default);
        async Task Expect(WebhookIssueReason reason)
        {
            await h.Service.CheckAsync(kind, "instance", default);
            Assert.Equal(reason, Assert.Single(h.Issues.Items).Reason);
        }
        h.Remote.Unreachable = true;
        await Expect(WebhookIssueReason.InstanceUnreachable);
        h.Remote.Unreachable = false;
        h.Remote.FailTests = true;
        await Expect(WebhookIssueReason.RequestRejected);
        h.Remote.FailTests = false;
        h.Remote.SuppressReceipt = true;
        await Expect(WebhookIssueReason.CallbackNotReceived);
        h.Remote.SuppressReceipt = false;
        await h.Service.CheckAsync(kind, "instance", default);
        Assert.Empty(h.Issues.Items);
        Assert.Equal(0, h.Remote.Updates);
        h.Remote.Agents.Clear();
        await Expect(WebhookIssueReason.WebhookMissing);
        await h.Service.ConfigureAsync(kind, "instance", new("http://app"), default);
        Assert.Empty(h.Issues.Items);
        h.Remote.Agents.Clear();
        await Expect(WebhookIssueReason.WebhookMissing);
        await h.Service.DeleteAsync(kind, "instance", default);
        Assert.Empty(h.Issues.Items);
    }

    [Fact]
    public async Task HandlerContinuesAfterBrokenAgentAndSkipsUnconfiguredConnections()
    {
        Harness h = new(ArrApplicationKind.Radarr);
        await h.Service.ConfigureAsync(ArrApplicationKind.Radarr, "instance", new("http://app"), default);
        var settings = h.Settings.Value;
        settings.SonarrInstances.Add(new() { Id = "missing", BaseUrl = "http://arr.invalid/proxy", ApiKey = "test-key", WebhookAgentId = 91 });
        settings.RadarrInstances.Add(new() { Id = "ignored" });
        settings.Seerr = new() { Id = "ignored" };
        using HttpClient http = new(h.Remote);
        SeerrWebhookService seerr = new(h.Settings, new(http), new(), new(), h.Issues.Check);
        WebhookCheckTaskHandler handler = new(h.Settings, h.Service, seerr, h.Issues);
        var reads = h.Remote.Reads;
        await handler.ExecuteAsync(default);
        Assert.Equal(reads + 2, h.Remote.Reads);
        Assert.Equal(2, h.Remote.VerifiedTests);
        Assert.Equal("missing", Assert.Single(h.Issues.Items).InstanceId);
        settings.SonarrInstances.Clear();
        settings.RadarrInstances.Clear();
        await handler.ExecuteAsync(default);
        Assert.Empty(h.Issues.Items);
        Assert.Equal(reads + 2, h.Remote.Reads);
    }

    [Theory]
    [InlineData(ArrApplicationKind.Sonarr, "url", true)]
    [InlineData(ArrApplicationKind.Radarr, "key", false)]
    [InlineData(ArrApplicationKind.Radarr, "source", true)]
    [InlineData(ArrApplicationKind.Sonarr, "agent", false)]
    [InlineData(ArrApplicationKind.Radarr, "removed", true)]
    public async Task CheckDiscardsResultsWhenConnectionChangesDuringTest(ArrApplicationKind kind, string edit, bool fails)
    {
        Harness h = new(kind);
        await h.Service.ConfigureAsync(kind, "instance", new("http://app"), default);
        var now = DateTimeOffset.UtcNow;
        WebhookIssue existing = new(kind, "instance", WebhookIssueReason.WebhookMissing, null, now, now);
        if (!fails) await h.Issues.SaveAsync(existing, default);

        // A settings edit must be able to finish while the remote test is still pending.
        ISettingsService settings = h.Settings;
        h.Remote.DuringTest = token => settings.UpdateAsync(value =>
        {
            var instances = kind == ArrApplicationKind.Sonarr ? value.SonarrInstances : value.RadarrInstances;
            var instance = instances.Single();
            switch (edit)
            {
                case "url": instance.BaseUrl = "http://replacement.invalid"; break;
                case "key": instance.ApiKey = "replacement-key"; break;
                case "source": instance.SnapshotSourceId = Guid.NewGuid(); break;
                case "agent": instance.WebhookAgentId++; break;
                case "removed": instances.Clear(); break;
            }
        }, token);
        h.Remote.FailTests = fails;
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        await h.Service.CheckAsync(kind, "instance", timeout.Token);

        if (fails) Assert.Empty(h.Issues.Items);
        else Assert.Equal(existing, Assert.Single(h.Issues.Items));
    }

    private sealed class Harness
    {
        public SettingsStub Settings { get; }
        public RemoteStub Remote { get; }
        public TestWebhookIssues Issues { get; } = new();
        public ArrWebhookService Service { get; }
        public Harness(ArrApplicationKind kind)
        {
            AppSettings value = new();
            (kind == ArrApplicationKind.Sonarr ? value.SonarrInstances : value.RadarrInstances).Add(new()
            { Id = "instance", Name = "ARR", BaseUrl = "http://arr.invalid/proxy", ApiKey = "test-key" });
            Settings = new(value);
            ArrWebhookOperations operations = new();
            Remote = new(kind, Settings, operations);
            Service = new(Settings, new ArrNotificationClient(new HttpClient(Remote)), operations, TimeProvider.System, Issues.Check);
        }
    }

    private sealed class SettingsStub(AppSettings settings) : ISettingsService
    {
        public AppSettings Value { get; private set; } = settings;
        public Task<AppSettings> GetAsync(CancellationToken cancellationToken) => Task.FromResult(JsonSerializer.Deserialize<AppSettings>(JsonSerializer.Serialize(Value))!);
        public Task<AppSettings> SaveAsync(AppSettings value, CancellationToken cancellationToken) { Value = value; return Task.FromResult(value); }
    }

    private sealed class RemoteStub(ArrApplicationKind kind, SettingsStub settings, ArrWebhookOperations operations) : HttpMessageHandler
    {
        public List<JsonObject> Agents { get; } = [];
        public int Reads { get; private set; }
        public int Deletes { get; private set; }
        public int Creates { get; private set; }
        public int Updates { get; private set; }
        public int VerifiedTests { get; private set; }
        public bool TokenPersistedBeforeCreate { get; private set; }
        public Func<CancellationToken, Task>? DuringTest { get; set; }
        public bool FailTests { get; set; }
        public bool SuppressReceipt { get; set; }
        public bool Unreachable { get; set; }
        private static JsonObject Schema => JsonNode.Parse("""
            {"implementation":"Webhook","name":"","onGrab":false,"onDownload":false,"onUpgrade":false,"onHealthIssue":false,"onApplicationUpdate":true,
             "fields":[{"name":"url"},{"name":"method","selectOptions":[{"name":"POST","value":1},{"name":"PUT","value":2}]},{"name":"headers"}]}
            """)!.AsObject();
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Assert.Equal("test-key", Assert.Single(request.Headers.GetValues("X-Api-Key")));
            Assert.StartsWith("/proxy/api/v3/notification", request.RequestUri!.AbsolutePath);
            if (Unreachable) throw new HttpRequestException("Unreachable");
            string path = request.RequestUri.AbsolutePath["/proxy/api/v3/notification".Length..].Trim('/');
            JsonObject? body = request.Content is null ? null : JsonNode.Parse(await request.Content.ReadAsStringAsync(cancellationToken))!.AsObject();
            if (path == "schema") return Json(new JsonArray(Schema));
            if (path == "test")
            {
                if (DuringTest is not null) await DuringTest(cancellationToken);
                if (FailTests) return new(HttpStatusCode.BadRequest);
                string challenge = body!["fields"]!.AsArray().OfType<JsonObject>().Single(field => field["name"]!.GetValue<string>() == "headers")
                    ["value"]!.AsArray().OfType<JsonObject>().Single(pair => pair["key"]!.GetValue<string>() == ArrWebhookOperations.VerificationHeader)["value"]!.GetValue<string>();
                operations.Confirm(kind, "instance", SuppressReceipt ? "wrong-challenge" : challenge);
                VerifiedTests++;
                return Json(new JsonObject());
            }
            if (request.Method == HttpMethod.Get)
            {
                Reads++;
                return Json(new JsonArray(Agents.Select(agent => agent.DeepClone()).ToArray()));
            }
            if (request.Method == HttpMethod.Delete)
            {
                Deletes++;
                Agents.RemoveAll(agent => agent["id"]!.GetValue<int>().ToString() == path.TrimStart('/'));
                return new(HttpStatusCode.NoContent);
            }
            if (request.Method == HttpMethod.Post)
            {
                TokenPersistedBeforeCreate = settings.Value.SonarrInstances.Concat(settings.Value.RadarrInstances).Single().WebhookToken?.Length == 43;
                Creates++; body!["id"] = Creates;
            }
            else { Updates++; Agents.RemoveAll(agent => agent["id"]!.GetValue<int>() == body!["id"]!.GetValue<int>()); }
            Agents.Add((JsonObject)body!.DeepClone());
            return Json(body);
        }
        private static HttpResponseMessage Json(JsonNode value) => new(HttpStatusCode.OK) { Content = new StringContent(value.ToJsonString()) };
    }
}
