using System.Net;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using LibManagarr.Api.Clients;
using LibManagarr.Api.Endpoints;
using LibManagarr.Api.Models.Auth;
using LibManagarr.Api.Options;
using LibManagarr.Api.Services;
using LibManagarr.Api.Services.Backup;
using System.Threading.RateLimiting;

return await ApplicationHostRunner.RunAsync(restart => RunHostAsync(args, restart));

static async Task<int> RunHostAsync(string[] args, ApplicationRestart restart)
{
    var builder = WebApplication.CreateBuilder(args);

    builder.Services.ConfigureHttpJsonOptions((options) =>
    {
        options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
        options.SerializerOptions.TypeInfoResolver = new DefaultJsonTypeInfoResolver
        {
            Modifiers = { ArrWebhookCredentials.HideToken, SeerrWebhookCredentials.HideSecret }
        };
    });
    builder.Services.AddOptions<FrontendOptions>()
        .Bind(builder.Configuration.GetSection(FrontendOptions.SectionName))
        .Validate(
            (options) => options.AllowedOrigins.Length > 0 &&
                options.AllowedOrigins.All((origin) => Uri.TryCreate(origin, UriKind.Absolute, out Uri? _)),
            "At least one valid frontend origin must be configured.")
        .ValidateOnStart();
    builder.Services.AddOptions<AuthOptions>()
        .Bind(builder.Configuration.GetSection(AuthOptions.SectionName))
        .ValidateOnStart();
    builder.Services.AddCors();
    builder.Services.AddSingleton(services => new StoragePaths(services.GetRequiredService<IHostEnvironment>(),
        services.GetRequiredService<IConfiguration>()[StoragePaths.ConfigDirectoryEnvironmentVariable]));
    builder.Services.AddSingleton<ISettingsService, JsonSettingsService>();
    builder.Services.AddSingleton<IHistoryStore, SqliteHistoryStore>();
    builder.Services.AddSingleton<IAccountStore, SqliteAccountStore>();
    builder.Services.AddSingleton(TimeProvider.System);
    builder.Services.AddSingleton<ArrEvents>();
    builder.Services.AddSingleton<SqliteDownloadStore>();
    builder.Services.AddScoped<ArrDownloadService>();
    builder.Services.AddSingleton<QueueSnapshotCache>();
    builder.Services.AddSingleton<QueueUpdateSignals>();
    builder.Services.AddMemoryCache();
    builder.Services.AddSingleton<QueueActions>();
    builder.Services.AddHostedService(provider => provider.GetRequiredService<QueueActions>());
    builder.Services.AddScoped<ArrDownloadQueueService>();
    builder.Services.AddHttpClient<ArrQueueClient>(client => client.Timeout = TimeSpan.FromSeconds(20));
    builder.Services.AddHostedService<ArrDownloadQueueBackgroundService>();
    builder.Services.AddSingleton<IWebhookIssueStore, SqliteWebhookIssueStore>();
    builder.Services.AddSingleton<WebhookCheck>();
    builder.Services.AddSingleton<ArrWebhookOperations>();
    builder.Services.AddScoped<ArrWebhookService>();
    builder.Services.AddHttpClient<ArrNotificationClient>(client => client.Timeout = TimeSpan.FromSeconds(20));
    builder.Services.AddHostedService<ArrEventSyncService>();
    builder.Services.AddSingleton(restart);
    builder.Services.AddSingleton<BackupOperationCoordinator>();
    builder.Services.AddSingleton<BackupStatusService>();
    builder.Services.AddSingleton<BackupCaptureService>();
    builder.Services.AddSingleton<BackupExportService>();
    builder.Services.AddSingleton<RestoreJournalStore>();
    builder.Services.AddSingleton<BackupImportRegistry>();
    builder.Services.AddSingleton<BackupImportService>();
    builder.Services.AddSingleton<RestoreBootstrapper>();
    builder.Services.AddSingleton<IPasswordHasher<AccountRecord>, PasswordHasher<AccountRecord>>();
    builder.Services.AddScoped<AccountService>();
    builder.Services.AddScoped<AuthSessionService>();
    builder.Services.AddScoped<TwoFactorService>();
    builder.Services.AddSingleton<LogFileService>();
    builder.Services.AddScoped<ArrConnectionTestService>();
    builder.Services.AddScoped<SnapshotSyncService>();
    builder.Services.AddScoped<ISnapshotSyncService, SnapshotSyncService>();
    builder.Services.AddScoped<CodecStatisticsService>();
    builder.Services.AddScoped<LanguageStatisticsService>();
    builder.Services.AddScoped<LibraryTrendStatisticsService>();
    builder.Services.AddSingleton<CalendarCache>();
    builder.Services.AddScoped<CalendarService>();
    builder.Services.AddSingleton<ReleaseOverviewCache>();
    builder.Services.AddScoped<ReleaseOverviewService>();
    ScheduledTaskCatalog.AddBuiltInScheduledTasks(builder.Services);
    builder.Services.AddSingleton<ScheduledTaskCatalog>();
    builder.Services.AddSingleton<IScheduledTaskStore, SqliteScheduledTaskStore>();
    builder.Services.AddSingleton<ScheduledTaskService>();
    builder.Services.AddSingleton<ScheduledTaskExecutionService>();
    builder.Services.AddHostedService<ScheduledTaskBackgroundService>();
    builder.Services.AddSingleton<ISymlinkFileSystem, RealSymlinkFileSystem>();
    builder.Services.AddSingleton<SymlinkChangeHub>();
    builder.Services.AddSingleton<ActivityRegistry>();
    builder.Services.AddSingleton<SymlinkInspectionCache>();
    builder.Services.AddHostedService<SymlinkInspectionBackgroundService>();
    builder.Services.AddSingleton<ISymlinkStore, SqliteSymlinkStore>();
    builder.Services.AddScoped<MediaPathMappingService>();
    builder.Services.AddScoped<SharedMediaPathService>();
    builder.Services.AddScoped<ExistingEpisodeFileInspector>();
    builder.Services.AddSingleton<SymlinkCapabilityService>();
    builder.Services.AddSingleton<SymlinkMatchingRequests>();
    builder.Services.AddSingleton<SymlinkSetupRequests>();
    builder.Services.AddSingleton<SymlinkDeletionRefreshRequests>();
    builder.Services.AddScoped<SymlinkDeletionRefreshService>();
    builder.Services.AddHostedService<SymlinkDeletionRefreshBackgroundService>();
    builder.Services.AddScoped<SymlinkSuggestionService>();
    builder.Services.AddScoped<SymlinkService>();
    builder.Services.AddScoped<SymlinkHealthService>();
    builder.Services.AddScoped<SymlinkLiveStateService>();
    builder.Services.AddScoped<SymlinkSetupRunner>();
    builder.Services.AddScoped<SonarrSpecialIntegrationService>();
    builder.Services.AddHostedService<SymlinkMatchingBackgroundService>();
    builder.Services.AddHostedService<SymlinkSetupBackgroundService>();
    builder.Services.AddHttpClient();
    builder.Services.AddHttpClient<SonarrClient>();
    builder.Services.AddHttpClient<RadarrClient>();
    builder.Services.AddSingleton<MediaTitleRefreshService>();
    builder.Services.AddHostedService<MediaTitleRefreshBackgroundService>();
    builder.Services.AddHttpClient<SeerrClient>();
    builder.Services.AddSingleton<PlaybackStore>();
    builder.Services.AddScoped<PlaybackService>();
    builder.Services.AddSingleton<PlaybackNotifications>();
    builder.Services.AddHostedService<PlaybackEventWorker>();
    builder.Services.AddHttpClient<JellyfinWebhookService>()
        .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
    builder.Services.AddHttpClient<IPlaybackProvider, JellyfinPlaybackProvider>()
        .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
    builder.Services.AddSingleton<RequestUpdateSignals>();
    builder.Services.AddSingleton<RequestCountService>();
    builder.Services.AddSingleton<SeerrWebhookService>();
    builder.Services.AddHostedService<RequestUpdatesBackgroundService>();
    builder.Services.AddHttpClient<IPosterCacheService, PosterCacheService>()
        .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
    builder.Services.AddTransient<LibraryPosterService>();

    builder.Services.AddHttpClient<GitHubReleasesClient>((client) => client.Timeout = TimeSpan.FromSeconds(10));

    builder.Services.AddDataProtection().SetApplicationName("LibManagarr");
    builder.Services.AddOptions<KeyManagementOptions>().Configure<StoragePaths, ILoggerFactory>((options, paths, loggerFactory) =>
        options.XmlRepository = new FileSystemXmlRepository(new DirectoryInfo(Path.Combine(paths.ConfigDirectory, "data-protection-keys")), loggerFactory));

    bool requireSecureCookies = builder.Configuration.GetValue(
        $"{AuthOptions.SectionName}:{nameof(AuthOptions.RequireSecureCookies)}",
        false);
    builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
        .AddCookie((options) =>
        {
            options.Cookie.Name = "LibManagarr.Auth";
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Lax;
            options.Cookie.Path = "/";
            options.Cookie.SecurePolicy = requireSecureCookies ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
            options.ExpireTimeSpan = AuthSessionService.SessionLifetime;
            options.SlidingExpiration = false;
            options.EventsType = typeof(AuthCookieEvents);
        });
    builder.Services.AddScoped<AuthCookieEvents>();
    builder.Services.AddAuthorization((options) =>
    {
        options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build();
    });
    builder.Services.AddAntiforgery((options) =>
    {
        options.HeaderName = "X-XSRF-TOKEN";
        options.Cookie.SameSite = SameSiteMode.Lax;
    });
    // The backup archive is the only multipart body this API accepts and it is deliberately larger than
    // the default form ceiling; the import route bounds the archive itself and refuses anything above it.
    builder.Services.Configure<FormOptions>((options) =>
        options.MultipartBodyLengthLimit = BackupArchiveFormat.MaxArchiveBytes + BackupUploadReader.BodyAllowance);
    builder.Services.AddRateLimiter((options) =>
    {
        options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
        options.AddPolicy("arr-event", context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 240,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
        // One window per source address. The framework creates it on the first request from that
        // address and retires the ones that stayed idle; the permit count inside it comes from the
        // settings with every request, so a change there acts without a restart.
        options.AddPolicy("auth", (httpContext) =>
        {
            ISettingsService settingsService = httpContext.RequestServices.GetRequiredService<ISettingsService>();
            TimeProvider timeProvider = httpContext.RequestServices.GetRequiredService<TimeProvider>();
            return RateLimitPartition.Get(
                httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                (_) => new AuthRateLimitWindow(settingsService, timeProvider));
        });
        options.OnRejected = static async (context, cancellationToken) =>
        {
            HttpContext httpContext = context.HttpContext;
            if (httpContext.GetEndpoint()?.Metadata.GetMetadata<ArrWebhookAuthenticationMetadata>() is not null
                || httpContext.GetEndpoint()?.Metadata.GetMetadata<JellyfinWebhookAuthenticationMetadata>() is not null
                || httpContext.GetEndpoint()?.Metadata.GetMetadata<SeerrWebhookAuthenticationMetadata>() is not null)
            {
                httpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
                return;
            }
            TimeProvider timeProvider = httpContext.RequestServices.GetRequiredService<TimeProvider>();
            // The answer names the time the rejecting window really has left instead of a fixed
            // minute, read from the same clock that counted the requests of that window.
            TimeSpan remaining = context.Lease.TryGetMetadata(MetadataName.RetryAfter, out TimeSpan retryAfter)
                ? retryAfter
                : AuthRateLimitWindow.WindowLength;
            await AuthProblems.TooManyRequests(remaining, httpContext, timeProvider.GetUtcNow()).ExecuteAsync(httpContext);
        };
    });

    builder.Logging.SetMinimumLevel(LogLevel.Trace);
    builder.Logging.AddFilter("Microsoft", LogLevel.Warning);
    builder.Logging.AddFilter("System", LogLevel.Warning);
    builder.Services.AddSingleton<ILoggerProvider, FileLoggerProvider>();

    await using var app = builder.Build();

    // Replacing settings and library data belongs to a process that does not use them yet, so a
    // prepared import is taken over at this point: before migrations, before the first settings read,
    // before the productive data protection provider and before the scheduler could write anything.
    RestoreJournal? restoreJournal = app.Services.GetRequiredService<RestoreJournalStore>().Read();
    RestoreBootstrapOutcome restoreOutcome = app.Services.GetRequiredService<RestoreBootstrapper>().Run(CancellationToken.None);
    if (restoreOutcome == RestoreBootstrapOutcome.Failed)
    {
        // Starting on a half imported state would present a broken installation as a working one. The
        // log names the files to move back by hand.
        return 1;
    }

    app.Services.GetRequiredService<BackupStatusService>().Update(restoreOutcome switch
        {
            RestoreBootstrapOutcome.Applied => BackupOperationPhase.Restored,
            RestoreBootstrapOutcome.RolledBack => BackupOperationPhase.RestoreRolledBack,
            _ => BackupOperationPhase.Idle
        }, operationId: restoreJournal?.OperationId);

    if (restoreOutcome == RestoreBootstrapOutcome.Applied)
    {
        // The register that came out of the archive says what was registered there and then, not what the
        // media tree holds now. Every entry is marked as owing its comparison before anything may be done
        // to it, which is why this happens here rather than in the import that prepared the files: the
        // database that has to carry the markers is the one that was just moved in.
        await using AsyncServiceScope restoreScope = app.Services.CreateAsyncScope();
        await restoreScope.ServiceProvider
            .GetRequiredService<SymlinkService>()
            .MarkRestoredEntriesAsync(CancellationToken.None);
    }

    StoragePaths storagePaths = app.Services.GetRequiredService<StoragePaths>();
    BackupStaging.CleanAbandonedProcessStaging(storagePaths.BackupsDirectory,
        app.Services.GetRequiredService<RestoreJournalStore>().Read()?.StagingDirectory);
    BackupStaging.TrimRollbackCopies(storagePaths.BackupsDirectory);

    // Import before hosted services start and before HTTP requests can mutate configuration.
    await app.Services.GetRequiredService<IScheduledTaskStore>().InitializeAsync(CancellationToken.None);

    await app.Services.GetRequiredService<PlaybackStore>().InitializeAsync(CancellationToken.None);
    FrontendOptions frontendOptions = app.Services.GetRequiredService<IOptions<FrontendOptions>>().Value;

    // X-Forwarded-* is honoured only for proxies the operator listed explicitly; everything
    // else keeps the raw connection address so rate limits and cookie security cannot be spoofed.
    string[] trustedProxies = builder.Configuration.GetSection("ForwardedHeaders:KnownProxies").Get<string[]>() ?? [];
    if (trustedProxies.Length > 0)
    {
        ForwardedHeadersOptions forwardedHeadersOptions = new()
        {
            ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto
        };
        forwardedHeadersOptions.KnownIPNetworks.Clear();
        forwardedHeadersOptions.KnownProxies.Clear();
        foreach (string proxy in trustedProxies)
        {
            forwardedHeadersOptions.KnownProxies.Add(IPAddress.Parse(proxy));
        }

        app.UseForwardedHeaders(forwardedHeadersOptions);
    }

    app.UseCors((policy) =>
    {
        policy.WithOrigins(frontendOptions.AllowedOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials();
    });

    // The release image bundles the built Angular app into wwwroot; local dev keeps serving
    // the SPA from `ng serve` and never has this file.
    bool spaInstalled = File.Exists(Path.Combine(app.Environment.ContentRootPath, "wwwroot", "index.html"));

    if (spaInstalled)
    {
        app.UseDefaultFiles();
        app.UseStaticFiles();
    }

    app.Use(async (context, next) =>
    {
        if (context.Request.Path.StartsWithSegments("/api")) context.Response.Headers.CacheControl = "no-store";
        await next(context);
    });
    app.UseAuthentication();
    app.UseAuthorization();

    app.UseMiddleware<ApiAntiforgeryMiddleware>();
    app.UseRateLimiter();

    app.MapAuthEndpoints();
    app.MapAccountEndpoints();
    app.MapSettingsEndpoints();
    app.MapGet("/api/notifications", async (ActivityRegistry activities, IScheduledTaskStore tasks,
        IHistoryStore history, CancellationToken token) =>
    {
        var failedTasks = (await tasks.GetAllAsync(token)).Where(task => task.LastAttempt is { Succeeded: false })
            .Select(task => task.TaskKey).ToArray();
        var syncTimes = await history.GetSyncTimesAsync(token);
        return new { activities = activities.GetSnapshot(), failedTasks, syncTimes };
    }).RequireAuthorization();
    app.MapGet("/api/activities", (ActivityRegistry activities) => activities.GetSnapshot()).RequireAuthorization();
    app.MapArrEventEndpoints();
    app.MapSeerrEventEndpoints();
    app.MapRequestLiveEndpoints();
    app.MapArrWebhookEndpoints();
    app.MapLogsEndpoints();
    app.MapSonarrEndpoints();
    app.MapRadarrEndpoints();
    app.MapMediaTitleEndpoints();
    app.MapStatisticsEndpoints();
    app.MapPlaybackEndpoints();
    app.MapJellyfinWebhooks();
    app.MapRequestEndpoints();
    app.MapCalendarEndpoints();
    app.MapQueueEndpoints();
    app.MapReleaseEndpoints();
    app.MapBackupEndpoints();

    // Unknown API paths must answer with a plain 404 problem instead of falling through to the
    // SPA shell with status 200.
    app.Map("/api/{**unknownApiPath}", () => TypedResults.Problem(
        statusCode: StatusCodes.Status404NotFound,
        title: "The requested API endpoint does not exist.")).AllowAnonymous();

    if (spaInstalled)
    {
        app.MapFallbackToFile("index.html").AllowAnonymous();
    }

    await app.StartAsync();
    await app.WaitForShutdownAsync();
    return 0;
}

public partial class Program
{
    protected Program()
    {
    }
}
