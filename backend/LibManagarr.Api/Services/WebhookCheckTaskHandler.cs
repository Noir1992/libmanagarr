using LibManagarr.Api.Models;

namespace LibManagarr.Api.Services;

public sealed class WebhookCheckTaskHandler(ISettingsService settings, ArrWebhookService arr,
    SeerrWebhookService seerr, IWebhookIssueStore issues) : IScheduledTaskHandler
{
    public string TaskKey => "webhookCheck";

    internal static IEnumerable<(ArrApplicationKind Kind, string Id)> Configured(AppSettings settings)
    {
        foreach (var instance in settings.SonarrInstances)
            if (instance.WebhookAgentId.HasValue) yield return (ArrApplicationKind.Sonarr, instance.Id);
        foreach (var instance in settings.RadarrInstances)
            if (instance.WebhookAgentId.HasValue) yield return (ArrApplicationKind.Radarr, instance.Id);
        if (settings.Seerr is { WebhookCallbackUrl: { Length: > 0 } } seerr)
            yield return (ArrApplicationKind.Seerr, seerr.Id);
        // TODO: Test the webhook delivery like for Arr and Seerr once the Jellyfin Webhook plugin supports a test.
        // https://github.com/jellyfin/jellyfin-plugin-webhook/issues/29
    }

    public async Task ExecuteAsync(CancellationToken cancellationToken)
    {
        foreach (var (kind, id) in Configured(await settings.GetSnapshotAsync(cancellationToken)))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (kind == ArrApplicationKind.Seerr) await seerr.CheckAsync(cancellationToken);
            else await arr.CheckAsync(kind, id, cancellationToken);
        }

        var saved = await issues.GetAllAsync(cancellationToken);
        var active = Configured(await settings.GetSnapshotAsync(cancellationToken)).ToHashSet();
        foreach (var issue in saved.Where(item => !active.Contains((item.Kind, item.InstanceId))))
            await issues.DeleteAsync(issue.Kind, issue.InstanceId, cancellationToken);
    }
}
