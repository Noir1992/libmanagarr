namespace LibManagarr.Api.Models;

public sealed record ArrWebhookStatus(
    bool Configured, bool Reachable, bool HasStoredIdentity, int? AgentId, string? AgentName,
    bool CallbackMatches, bool OwnershipConflict, string[] EventNames, int Duplicates, string? CallbackUrl);

public sealed record ConfigureArrWebhookRequest(string CallbackBaseUrl, bool ConsolidateDuplicates = false, string? ApplicationOrigin = null);
