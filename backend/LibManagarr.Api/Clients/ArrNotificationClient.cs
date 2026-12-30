using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using LibManagarr.Api.Models;

namespace LibManagarr.Api.Clients;

public sealed class ArrNotificationClient(HttpClient client)
{
    public async Task<JsonNode?> SendAsync(ArrInstanceSettings instance, HttpMethod method, string path,
        JsonNode? body, CancellationToken token)
    {
        using HttpRequestMessage request = new(method, new Uri(new Uri(instance.BaseUrl.TrimEnd('/') + "/api/v3/notification/"), path));
        request.Headers.Add("X-Api-Key", instance.ApiKey);
        if (body is not null) request.Content = JsonContent.Create(body);
        try
        {
            using HttpResponseMessage response = await client.SendAsync(request, token);
            if (!response.IsSuccessStatusCode)
                throw await FailureAsync(instance, method, path, body, response, token);
            if (method == HttpMethod.Delete || response.Content.Headers.ContentLength == 0) return null;
            string json = await response.Content.ReadAsStringAsync(token);
            return string.IsNullOrWhiteSpace(json) ? null : JsonNode.Parse(json);
        }
        catch (HttpRequestException)
        {
            throw new ApiProblemException(502, "ARR unavailable", "The ARR instance could not be reached.", WebhookIssueReason.InstanceUnreachable);
        }
        catch (OperationCanceledException) when (!token.IsCancellationRequested)
        {
            throw new ApiProblemException(502, "ARR unavailable", "The ARR notification request timed out.", WebhookIssueReason.InstanceUnreachable);
        }
        catch (System.Text.Json.JsonException)
        {
            throw new ApiProblemException(502, "Invalid ARR response", "The ARR instance returned an invalid notification response.", WebhookIssueReason.RequestRejected);
        }
    }

    private static async Task<ApiProblemException> FailureAsync(ArrInstanceSettings instance, HttpMethod method,
        string path, JsonNode? body, HttpResponseMessage response, CancellationToken token)
    {
        string operation = (method.Method, path) switch
        {
            (_, "test") => "testing the webhook",
            (_, "schema") => "loading the webhook schema",
            ("POST", _) => "creating the webhook",
            ("PUT", _) => "updating the webhook",
            ("DELETE", _) => "removing the webhook",
            _ => "loading notification settings"
        };
        List<string> messages = [];
        try
        {
            using JsonDocument document = JsonDocument.Parse(await response.Content.ReadAsStringAsync(token));
            if (document.RootElement.ValueKind == JsonValueKind.Array)
            {
                foreach (JsonElement error in document.RootElement.EnumerateArray().Take(5))
                {
                    string? message = Text(error, "errorMessage");
                    if (message is null) continue;
                    string? field = Text(error, "propertyName");
                    messages.Add(field is null ? message : $"{field}: {message}");
                }
            }
            else
            {
                string? message = Text(document.RootElement, "detail") ?? Text(document.RootElement, "message");
                if (message is not null) messages.Add(message);
            }
        }
        catch (JsonException)
        {
            // Proxies can return HTML or empty bodies. Keep the operation and HTTP status useful.
        }

        string detail = $"ARR instance “{instance.Name}” rejected {operation} (HTTP {(int)response.StatusCode} {response.StatusCode}). ";
        detail += messages.Count == 0 ? "ARR did not provide a readable error message. Check its notification settings."
            : string.Join("; ", messages);
        if (response.StatusCode is System.Net.HttpStatusCode.Unauthorized or System.Net.HttpStatusCode.Forbidden)
            detail += " Check the API key and access permissions for this ARR instance.";
        else if (method == HttpMethod.Post || method == HttpMethod.Put)
        {
            string? callback = body?["fields"]?.AsArray().OfType<JsonObject>()
                .FirstOrDefault(field => field["name"]?.GetValue<string>() == "url")?["value"]?.GetValue<string>();
            if (Uri.TryCreate(callback, UriKind.Absolute, out Uri? uri) && uri.IsLoopback)
                detail += " The callback address uses localhost or a loopback address. If ARR runs in Docker, this points to its own container. Use a LibManagarr host or service address reachable from ARR.";
        }

        // ARR may echo submitted values in a validation message. Never return credentials.
        IEnumerable<string?> secrets = [instance.ApiKey, instance.WebhookToken];
        IEnumerable<string?> headerValues = body?["fields"]?.AsArray().OfType<JsonObject>()
            .FirstOrDefault(field => field["name"]?.GetValue<string>() == "headers")?["value"]?
            .AsArray().OfType<JsonObject>().Select(header => header["value"]?.GetValue<string>()) ?? [];
        foreach (string secret in secrets.Concat(headerValues).OfType<string>().Where(value => value.Length > 0).OrderByDescending(value => value.Length))
        {
            detail = detail.Replace(secret, "[redacted]", StringComparison.Ordinal);
            detail = detail.Replace(Uri.EscapeDataString(secret), "[redacted]", StringComparison.Ordinal);
        }
        if (detail.Length > 2000) detail = detail[..2000] + "…";
        return new ApiProblemException(502, "ARR notification request failed", detail, WebhookIssueReason.RequestRejected);
    }

    private static string? Text(JsonElement element, string property) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out JsonElement value)
        && value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(value.GetString()) ? value.GetString() : null;
}
