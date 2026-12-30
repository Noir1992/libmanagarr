using System.Text.Json.Nodes;
using System.Globalization;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class ArrWebhookService(ISettingsService settings, ArrNotificationClient client,
    ArrWebhookOperations operations, TimeProvider clock, WebhookCheck check)
{
    private static readonly HashSet<string> EnabledEvents = ["onGrab", "onDownload", "onUpgrade", "onImportComplete", "onRename",
        "onSeriesAdd", "onSeriesDelete", "onEpisodeFileDelete", "onEpisodeFileDeleteForUpgrade", "onMovieAdded", "onMovieDelete",
        "onMovieFileDelete", "onMovieFileDeleteForUpgrade", "onManualInteractionRequired"];

    private static readonly HashSet<string> DisabledEvents = ["onHealthIssue", "onHealthRestored", "onApplicationUpdate",
        "onDownloadFailure", "onImportFailure", "onGrabFailure", "onAuthenticationFailure"];

    public static string CallbackUrl(string callbackBaseUrl, string id)
    {
        if (!Uri.TryCreate(callbackBaseUrl?.Trim(), UriKind.Absolute, out Uri? uri)
            || uri.Scheme is not ("http" or "https") || uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0)
            throw new ApiProblemException(400, "Invalid callback address", "Provide an absolute HTTP(S) base address without credentials, query or fragment.");
        return uri.AbsoluteUri.TrimEnd('/') + "/api/integrations/arr-events/" + Uri.EscapeDataString(id);
    }

    public async Task<ArrWebhookStatus> GetAsync(ArrApplicationKind kind, string id, string? callbackBaseUrl, CancellationToken token, string? applicationOrigin = null)
    {
        ArrInstanceSettings instance = await InstanceAsync(kind, id, token);
        string? desired = callbackBaseUrl is null ? instance.WebhookCallbackUrl : CallbackUrl(callbackBaseUrl, id);
        try
        {
            JsonObject[] agents = await AgentsAsync(instance, token);
            ArrWebhookStatus status = Status(instance, agents, desired);
            if (applicationOrigin is not null && instance.WebhookApplicationOrigin != Origin(applicationOrigin))
                return status with { Configured = false, CallbackMatches = false };
            return status;
        }
        catch (ApiProblemException exception) when (exception.StatusCode == 502)
        {
            return new(false, false, HasIdentity(instance), instance.WebhookAgentId, null, false, false, [], 0, instance.WebhookCallbackUrl);
        }
    }

    public async Task CheckAsync(ArrApplicationKind kind, string id, CancellationToken token)
    {
        await operations.Gate.WaitAsync(token);
        try
        {
            var instance = Instances(await settings.GetSnapshotAsync(token), kind).FirstOrDefault(value => value.Id == id);
            if (instance?.WebhookAgentId is null) return;
            var result = await WebhookCheck.EvaluateAsync(async () =>
            {
                var agents = await AgentsAsync(instance, token);
                var agent = agents.FirstOrDefault(value => IsWebhook(value) && value["id"]?.GetValue<int>() == instance.WebhookAgentId);
                if (agent is null) return new(WebhookIssueReason.WebhookMissing, "Missing");
                var failure = WebhookCheckFailure.Configuration(CheckDifferences(instance, agents, agent));
                if (failure is not null) return failure;
                await VerifyAsync(kind, instance, agent, token);
                return null;
            }, token);

            // Settings edits can finish during the remote call. Keep validation and the issue write atomic with respect to those edits.
            using var lease = await settings.BeginUpdateAsync(token);
            var current = Instances(await settings.GetSnapshotAsync(token), kind).FirstOrDefault(value => value.Id == id);
            if (current is null || current.SnapshotSourceId != instance.SnapshotSourceId
                || current.BaseUrl != instance.BaseUrl || current.ApiKey != instance.ApiKey
                || current.WebhookAgentId != instance.WebhookAgentId) return;

            await check.ApplyAsync(kind, id, current.Name, result, token);
        }
        finally { operations.Gate.Release(); }
    }

    public async Task<ArrWebhookStatus> ConfigureAsync(ArrApplicationKind kind, string id, ConfigureArrWebhookRequest request, CancellationToken token)
    {
        string desired = CallbackUrl(request.CallbackBaseUrl, id);
        string? origin = request.ApplicationOrigin is null ? null : Origin(request.ApplicationOrigin);
        await operations.Gate.WaitAsync(token);
        try
        {
            ArrInstanceSettings instance = await InstanceAsync(kind, id, token);
            JsonObject[] all = await AgentsAsync(instance, token);
            JsonObject[] owned = Owned(instance, all);
            if (HasConflict(instance, all, owned, desired))
                throw new ApiProblemException(409, "Webhook ownership conflict", "A matching ARR agent has different credentials. It was not changed. Resolve it in ARR first.");
            if (owned.Length > 1 && !request.ConsolidateDuplicates)
                throw new ApiProblemException(409, "Duplicate webhooks", "Confirm consolidation before updating duplicate webhook agents.");

            var status = Status(instance, all, desired);
            if (status.Configured)
            {
                await VerifyAsync(kind, instance, owned.Single(), token);
                await MarkVerifiedAsync(kind, instance, origin, token);
                await check.ClearAsync(kind, id, token);
                return status;
            }

            JsonObject schema = (await client.SendAsync(instance, HttpMethod.Get, "schema", null, token))?.AsArray()
                .OfType<JsonObject>().FirstOrDefault(agent => agent["implementation"]?.GetValue<string>() == "Webhook")
                ?? throw new ApiProblemException(502, "Webhook unavailable", "The ARR instance does not offer a Webhook notification schema.");
            if (string.IsNullOrEmpty(instance.WebhookToken))
            {
                string secret = ArrWebhookCredentials.CreateToken();
                await SaveAsync(kind, instance, current => current.WebhookToken = secret, token);
                instance = await InstanceAsync(kind, id, token);
            }
            // Persist the intended address even if ARR validation fails; retry can identify this pending setup.
            await SaveAsync(kind, instance, current => { current.WebhookCallbackUrl = desired; current.WebhookVerifiedAt = null; }, token);
            JsonObject? previous = owned.FirstOrDefault(agent => agent["id"]?.GetValue<int>() == instance.WebhookAgentId) ?? owned.FirstOrDefault();
            JsonObject agent = (JsonObject)schema.DeepClone();
            if (previous is not null) agent["id"] = previous["id"]!.DeepClone();
            agent["name"] = previous?["name"]?.DeepClone() ?? JsonValue.Create("LibManagarr");
            agent["tags"] = new JsonArray();
            foreach (string name in agent.Select(property => property.Key).Where(name => name.StartsWith("on", StringComparison.Ordinal)).ToArray())
                agent[name] = EnabledEvents.Contains(name);
            SetField(agent, "url", JsonValue.Create(desired));
            JsonObject method = Fields(schema).Single(field => field["name"]?.GetValue<string>() == "method");
            JsonNode post = method["selectOptions"]!.AsArray().OfType<JsonObject>().Single(option => option["name"]?.GetValue<string>() == "POST")["value"]!;
            SetField(agent, "method", post.DeepClone());
            SetField(agent, "headers", new JsonArray(
                new JsonObject { ["key"] = ArrWebhookCredentials.HeaderName, ["value"] = instance.WebhookToken }));
            JsonObject saved = (await client.SendAsync(instance, previous is null ? HttpMethod.Post : HttpMethod.Put,
                previous is null ? "" : agent["id"]!.GetValue<int>().ToString(CultureInfo.InvariantCulture), agent, token))?.AsObject()
                ?? throw new ApiProblemException(502, "Invalid ARR response", "The ARR instance did not return the saved agent.");
            int agentId = saved["id"]!.GetValue<int>();
            await SaveAsync(kind, instance, current => current.WebhookAgentId = agentId, token);
            await VerifyAsync(kind, instance, saved, token);
            JsonObject[] readback = await AgentsAsync(instance, token);
            ArrInstanceSettings stored = await InstanceAsync(kind, id, token);
            JsonObject? verified = Owned(stored, readback).SingleOrDefault(value => value["id"]!.GetValue<int>() == agentId);
            if (verified is null || ConfigurationDifferences(verified, desired).Any())
                throw new ApiProblemException(502, "Webhook not verified", "The saved ARR agent does not match the requested callback and events.");
            await MarkVerifiedAsync(kind, instance, origin, token);
            foreach (JsonObject duplicate in owned.Where(value => value["id"]!.GetValue<int>() != agentId))
                await client.SendAsync(instance, HttpMethod.Delete, duplicate["id"]!.GetValue<int>().ToString(CultureInfo.InvariantCulture), null, token);
            await check.ClearAsync(kind, id, token);
            return await GetAsync(kind, id, request.CallbackBaseUrl, token, origin);
        }
        finally { operations.Gate.Release(); }
    }

    private Task MarkVerifiedAsync(ArrApplicationKind kind, ArrInstanceSettings instance, string? origin, CancellationToken token) =>
        SaveAsync(kind, instance, current =>
        {
            current.WebhookVerifiedAt = clock.GetUtcNow();
            current.WebhookApplicationOrigin = origin;
        }, token);

    private Task VerifyAsync(ArrApplicationKind kind, ArrInstanceSettings instance, JsonObject agent, CancellationToken token)
    {
        // Only the test request needs a challenge. Leave the stored notification untouched.
        string challenge = Guid.NewGuid().ToString("N");
        JsonObject test = agent.DeepClone().AsObject();
        SetField(test, "headers", new JsonArray(
            new JsonObject { ["key"] = ArrWebhookCredentials.HeaderName, ["value"] = instance.WebhookToken },
            new JsonObject { ["key"] = ArrWebhookOperations.VerificationHeader, ["value"] = challenge }));
        return operations.VerifyAsync(kind, instance.Id, challenge,
            async () => { await client.SendAsync(instance, HttpMethod.Post, "test", test, token); }, clock, token);
    }

    public async Task DeleteAsync(ArrApplicationKind kind, string id, CancellationToken token)
    {
        await operations.Gate.WaitAsync(token);
        try
        {
            ArrInstanceSettings instance = await InstanceAsync(kind, id, token);
            JsonObject[] owned = Owned(instance, await AgentsAsync(instance, token));
            foreach (JsonObject agent in owned)
                await client.SendAsync(instance, HttpMethod.Delete, agent["id"]!.GetValue<int>().ToString(CultureInfo.InvariantCulture), null, token);
            if (owned.Length > 0 && Owned(instance, await AgentsAsync(instance, token)).Length != 0)
                throw new ApiProblemException(502, "Webhook still present", "ARR did not remove the webhook agent.");
            await SaveAsync(kind, instance, current =>
            {
                current.WebhookToken = null; current.WebhookCallbackUrl = null;
                current.WebhookAgentId = null; current.WebhookVerifiedAt = null; current.WebhookApplicationOrigin = null;
            }, token);
            await check.ClearAsync(kind, id, token);
        }
        finally { operations.Gate.Release(); }
    }

    private async Task<ArrInstanceSettings> InstanceAsync(ArrApplicationKind kind, string id, CancellationToken token) =>
        Instances(await settings.GetSnapshotAsync(token), kind).FirstOrDefault(value => value.Id == id)
        ?? throw new ApiProblemException(404, "ARR instance not found", "No ARR instance exists for this id.");

    private static List<ArrInstanceSettings> Instances(AppSettings value, ArrApplicationKind kind) => kind switch
    {
        ArrApplicationKind.Sonarr => value.SonarrInstances,
        ArrApplicationKind.Radarr => value.RadarrInstances,
        _ => throw new ApiProblemException(400, "Invalid ARR kind", "Only Sonarr and Radarr support these webhooks.")
    };

    private async Task SaveAsync(ArrApplicationKind kind, ArrInstanceSettings original, Action<ArrInstanceSettings> update, CancellationToken token)
    {
        await settings.UpdateAsync(current =>
        {
            ArrInstanceSettings? instance = Instances(current, kind).FirstOrDefault(value => value.Id == original.Id);
            if (instance is null || instance.BaseUrl != original.BaseUrl || instance.ApiKey != original.ApiKey)
                throw new ApiProblemException(409, "ARR instance changed", "The ARR instance changed during webhook setup. Reload its settings.");
            update(instance);
        }, token);
    }

    private async Task<JsonObject[]> AgentsAsync(ArrInstanceSettings instance, CancellationToken token) =>
        (await client.SendAsync(instance, HttpMethod.Get, "", null, token))?.AsArray().OfType<JsonObject>().ToArray()
        ?? throw new ApiProblemException(502, "Invalid ARR response", "The ARR notification list was missing.");

    private static bool HasIdentity(ArrInstanceSettings instance) => instance.WebhookToken is not null || instance.WebhookAgentId.HasValue;
    private static string Origin(string value)
    {
        _ = CallbackUrl(value, "validation");
        Uri uri = new(value);
        if (uri.AbsolutePath != "/") throw new ApiProblemException(400, "Invalid application origin", "Provide only the application's HTTP(S) origin.");
        return uri.GetLeftPart(UriPartial.Authority);
    }
    private static IEnumerable<JsonObject> Fields(JsonObject agent) => agent["fields"]?.AsArray().OfType<JsonObject>() ?? [];
    private static string? Url(JsonObject agent) => Fields(agent).FirstOrDefault(field => field["name"]?.GetValue<string>() == "url")?["value"]?.GetValue<string>();
    private static bool IsWebhook(JsonObject agent) => agent["implementation"]?.GetValue<string>() == "Webhook";
    private static string? Secret(JsonObject agent) => Fields(agent).FirstOrDefault(field => field["name"]?.GetValue<string>() == "headers")?["value"]?
        .AsArray().OfType<JsonObject>().FirstOrDefault(pair => string.Equals(pair["key"]?.GetValue<string>(), ArrWebhookCredentials.HeaderName, StringComparison.OrdinalIgnoreCase))?["value"]?.GetValue<string>();
    private static JsonObject[] Owned(ArrInstanceSettings instance, JsonObject[] agents) => agents.Where(agent => IsWebhook(agent)
        && (Url(agent) == instance.WebhookCallbackUrl || agent["id"]?.GetValue<int>() == instance.WebhookAgentId)
        && ArrWebhookCredentials.Matches(instance.WebhookToken, Secret(agent))).ToArray();
    private static IEnumerable<string> CheckDifferences(ArrInstanceSettings instance, JsonObject[] agents, JsonObject agent)
    {
        var owned = Owned(instance, agents);
        if (!owned.Contains(agent)) yield return "Authentication";
        if (owned.Any(other => other != agent)) yield return "Duplicate";
        if (HasConflict(instance, agents.Where(other => other != agent), owned, instance.WebhookCallbackUrl))
            yield return "Conflict";
        foreach (var difference in ConfigurationDifferences(agent, instance.WebhookCallbackUrl)) yield return difference;
    }

    private static IEnumerable<string> ConfigurationDifferences(JsonObject agent, string? desired)
    {
        if (desired is null || Url(agent) != desired) yield return "CallbackUrl";
        if (agent["tags"] is JsonArray { Count: > 0 }) yield return "Tags";
        var fields = Fields(agent);
        if (fields.FirstOrDefault(field => field["name"]?.GetValue<string>() == "method")?["value"]?.GetValue<int>() != 1)
            yield return "Method";
        if (fields.FirstOrDefault(field => field["name"]?.GetValue<string>() == "headers")?["value"] is JsonArray { Count: > 1 })
            yield return "Headers";

        // Event availability differs across Sonarr and Radarr versions.
        foreach (var (name, value) in agent)
        {
            if (!name.StartsWith("on", StringComparison.Ordinal)) continue;
            if (agent["supports" + char.ToUpperInvariant(name[0]) + name[1..]]?.GetValue<bool>() == false) continue;
            bool expected = EnabledEvents.Contains(name);
            if (value?.GetValue<bool>() == expected) continue;
            if (expected) yield return "EnableEvent:" + name;
            else yield return DisabledEvents.Contains(name) ? "DisableEvent:" + name : "ExtraEvents";
        }
        if (!agent.ContainsKey("onGrab")) yield return "EnableEvent:onGrab";
        if (!agent.ContainsKey("onDownload")) yield return "EnableEvent:onDownload";
    }

    private static void SetField(JsonObject agent, string name, JsonNode? value) =>
        Fields(agent).Single(field => field["name"]?.GetValue<string>() == name)["value"] = value;

    private static bool HasConflict(ArrInstanceSettings instance, IEnumerable<JsonObject> agents, JsonObject[] owned, string? desired) =>
        agents.Any(agent => IsWebhook(agent) && !owned.Contains(agent)
            && (agent["id"]?.GetValue<int>() == instance.WebhookAgentId
                || (Url(agent) is string url && (url == desired || url == instance.WebhookCallbackUrl))));

    private static ArrWebhookStatus Status(ArrInstanceSettings instance, JsonObject[] agents, string? desired)
    {
        JsonObject[] owned = Owned(instance, agents);
        JsonObject? agent = owned.FirstOrDefault(value => value["id"]?.GetValue<int>() == instance.WebhookAgentId) ?? owned.FirstOrDefault();
        bool conflict = HasConflict(instance, agents, owned, desired);
        bool matches = desired is not null && agent is not null && Url(agent) == desired;
        return new(owned.Length == 1 && !conflict && instance.WebhookVerifiedAt.HasValue && !ConfigurationDifferences(owned[0], desired).Any(),
            true, HasIdentity(instance), agent?["id"]?.GetValue<int>(), agent?["name"]?.GetValue<string>(), matches, conflict,
            agent is null ? [] : EnabledEvents.Where(name => agent[name]?.GetValue<bool>() == true).Order().ToArray(), Math.Max(0, owned.Length - 1), instance.WebhookCallbackUrl);
    }
}
