using LibManagarr.Api.Models;
using LibManagarr.Api.Services;
using LibManagarr.Api.Services.Backup;

namespace LibManagarr.Api.Tests.Services;

public sealed class ArrWebhookCredentialsTests
{
    [Fact]
    public void GeneratedTokensAreIndependentAndMatchOnlyAnExactConfiguredSecret()
    {
        string first = ArrWebhookCredentials.CreateToken();
        string second = ArrWebhookCredentials.CreateToken();
        Assert.Equal(43, first.Length);
        Assert.Matches("^[A-Za-z0-9_-]{43}$", first);
        Assert.NotEqual(first, second);
        Assert.True(ArrWebhookCredentials.Matches(first, first));
        Assert.False(ArrWebhookCredentials.Matches(first, second));
        Assert.False(ArrWebhookCredentials.Matches(null, first));
        Assert.False(ArrWebhookCredentials.Matches(first, null));
        Assert.False(ArrWebhookCredentials.Matches("", ""));
        Assert.False(ArrWebhookCredentials.Matches(first, first + " "));
    }

    [Fact]
    public void PreservingByStableIdPreventsClientOverridesAndRejectsCredentialsOnNewInstances()
    {
        ArrInstanceSettings stored = new()
        { Id = UuidV7.Create(), WebhookToken = ArrWebhookCredentials.CreateToken(), WebhookAgentId = 12, WebhookCallbackUrl = "http://app/old" };
        ArrInstanceSettings edit = new()
        { Id = stored.Id, WebhookToken = "overwritten", WebhookAgentId = 99, WebhookCallbackUrl = "http://other" };
        ArrWebhookCredentials.Preserve(edit, [stored]);
        Assert.Equal(stored.WebhookToken, edit.WebhookToken);
        Assert.Equal(12, edit.WebhookAgentId);
        Assert.Equal("http://app/old", edit.WebhookCallbackUrl);

        edit.Id = UuidV7.Create();
        ArrWebhookCredentials.Preserve(edit, [stored]);
        Assert.Null(edit.WebhookToken);
        Assert.Null(edit.WebhookAgentId);
        Assert.Null(edit.WebhookCallbackUrl);
    }

    [Fact]
    public async Task SettingsReloadRetainsWebhookIdentityForBothArrKinds()
    {
        using TestStorageEnvironment environment = new();
        StoragePaths paths = new(environment);
        InMemoryHistoryStore history = new();
        BackupOperationCoordinator writes = new(TimeProvider.System);
        JsonSettingsService service = new(paths, new(TimeProvider.System, paths), history, writes);
        string token = ArrWebhookCredentials.CreateToken();
        AppSettings settings = new()
        {
            SonarrInstances = [new() { Id = UuidV7.Create(), WebhookToken = token, WebhookAgentId = 7, WebhookCallbackUrl = "http://app/sonarr" }],
            RadarrInstances = [new() { Id = UuidV7.Create(), WebhookToken = token, WebhookAgentId = 8, WebhookCallbackUrl = "http://app/radarr" }]
        };
        await service.SaveAsync(settings, default);
        JsonSettingsService restarted = new(paths, new(TimeProvider.System, paths), history, writes);
        AppSettings loaded = await restarted.GetSnapshotAsync(default);
        Assert.Equal(token, Assert.Single(loaded.SonarrInstances).WebhookToken);
        Assert.Equal(token, Assert.Single(loaded.RadarrInstances).WebhookToken);
        Assert.Equal(7, loaded.SonarrInstances[0].WebhookAgentId);
        Assert.Equal(8, loaded.RadarrInstances[0].WebhookAgentId);
        Assert.Equal("http://app/sonarr", loaded.SonarrInstances[0].WebhookCallbackUrl);
        Assert.Equal("http://app/radarr", loaded.RadarrInstances[0].WebhookCallbackUrl);
    }
}
