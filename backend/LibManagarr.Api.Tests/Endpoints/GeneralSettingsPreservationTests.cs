using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Http.HttpResults;
using LibManagarr.Api.Endpoints;
using LibManagarr.Api.Models;
using LibManagarr.Api.Services;

namespace LibManagarr.Api.Tests.Endpoints;

public sealed class GeneralSettingsPreservationTests
{
    [Theory]
    [InlineData("Blue")]
    [InlineData("Violet")]
    [InlineData("Teal")]
    [InlineData("Green")]
    [InlineData("Pink")]
    public async Task BothPuts_RoundTripAccentAndPreserveItWhenOmittedOrNull(string color)
    {
        StubSettingsService service = new(new AppSettings { AccentColor = "Pink" });
        Assert.IsType<NoContent>((await SaveGeneral(new() { AccentColor = color }, service)).Result);
        Assert.Equal(color, service.Saved!.AccentColor);
        Assert.IsType<NoContent>((await SaveGeneral(new(), service)).Result);
        Assert.IsType<NoContent>((await SaveGeneral(new() { AccentColor = null }, service)).Result);
        Assert.IsType<NoContent>((await SaveFull("{}", service)).Result);
        Assert.IsType<NoContent>((await SaveFull("""{"accentColor":null}""", service)).Result);
        var response = await Invoke<Ok<GeneralSettingsDto>>("GetGeneralSettingsAsync", service, CancellationToken.None);
        Assert.Equal(color, response.Value!.AccentColor);

        Assert.IsType<NoContent>((await SaveFull("""{"accentColor":"Blue"}""", service)).Result);
        Assert.Equal("Blue", service.Saved!.AccentColor);
        Assert.IsType<NoContent>((await SaveFull(JsonSerializer.Serialize(new { accentColor = color }), service)).Result);
        Assert.Equal(color, service.Saved!.AccentColor);
    }

    [Theory]
    [InlineData("")]
    [InlineData("teal")]
    [InlineData("#ff0000")]
    public async Task BothPuts_RejectInvalidAccentWithoutSaving(string color)
    {
        StubSettingsService service = new(new AppSettings());
        var general = await SaveGeneral(new() { AccentColor = color }, service);
        var full = await SaveFull(JsonSerializer.Serialize(new { accentColor = color }), service);
        foreach (var result in new[] { general.Result, full.Result })
            Assert.Contains("accentColor", Assert.IsType<ValidationProblem>(result).ProblemDetails.Errors.Keys);
        Assert.Null(service.Saved);
    }

    [Fact]
    public async Task FullPut_RejectsNumericAccentWithoutSaving()
    {
        StubSettingsService service = new(new AppSettings());
        Assert.IsType<ValidationProblem>((await SaveFull("""{"accentColor":42}""", service)).Result);
        Assert.Null(service.Saved);
    }

    [Fact]
    public async Task SaveGeneralSettings_ShouldPreserveSnapshotsAndFilterValues()
    {
        AppSettings settings = new()
        {
            SonarrSnapshots = [new() { InstanceId = "s" }], RadarrSnapshots = [new() { InstanceId = "r" }],
            LibraryFilterValues = [new() { VideoCodecs = ["HEVC"] }]
        };
        StubSettingsService service = new(settings);
        MethodInfo handler = typeof(SettingsEndpoints).GetMethod("SaveGeneralSettingsAsync", BindingFlags.NonPublic | BindingFlags.Static)!;
        var task = (Task<Results<NoContent, ValidationProblem>>)handler.Invoke(null,
            [new GeneralSettingsUpdateRequest { Language = AppLanguage.De, Theme = ThemeMode.Dark }, service, CancellationToken.None])!;

        Assert.IsType<NoContent>((await task).Result);
        Assert.NotNull(service.Saved);
        Assert.Equal(AppLanguage.De, service.Saved.Language);
        Assert.Equal(ThemeMode.Dark, service.Saved.Theme);
        Assert.Same(settings.SonarrSnapshots, service.Saved.SonarrSnapshots);
        Assert.Same(settings.RadarrSnapshots, service.Saved.RadarrSnapshots);
        Assert.Same(settings.LibraryFilterValues, service.Saved.LibraryFilterValues);
    }

    [Fact]
    public async Task SaveGeneralSettings_KeepsStoredAuthProtection_WhenTheRequestOmitsIt()
    {
        AppSettings settings = new()
        {
            AuthProtection = new AuthProtectionSettings { RequestsPerMinute = 3, MaxFailedAttempts = 2 }
        };
        StubSettingsService service = new(settings);

        await SaveGeneral(new GeneralSettingsUpdateRequest { Language = AppLanguage.De, Theme = ThemeMode.Dark }, service);

        Assert.NotNull(service.Saved);
        Assert.Equal(3, service.Saved.AuthProtection.RequestsPerMinute);
        Assert.Equal(2, service.Saved.AuthProtection.MaxFailedAttempts);
    }

    [Fact]
    public async Task SaveGeneralSettings_AppliesAuthProtection_WhenTheRequestCarriesIt()
    {
        StubSettingsService service = new(new AppSettings());

        await SaveGeneral(
            new GeneralSettingsUpdateRequest
            {
                Language = AppLanguage.De,
                Theme = ThemeMode.Dark,
                AuthProtection = new AuthProtectionSettings { RequestsPerMinute = 42, MaxFailedAttempts = 7 }
            },
            service);

        Assert.NotNull(service.Saved);
        Assert.Equal(42, service.Saved.AuthProtection.RequestsPerMinute);
        Assert.Equal(7, service.Saved.AuthProtection.MaxFailedAttempts);
    }

    [Fact]
    public async Task FullPut_KeepsStoredAuthProtection_WhenTheBodyOmitsTheSection()
    {
        AppSettings settings = new()
        {
            AuthProtection = new AuthProtectionSettings { RequestsPerMinute = 3, MaxFailedAttempts = 2 }
        };
        StubSettingsService service = new(settings);

        Assert.IsType<NoContent>((await SaveFull("""{"language":"de","theme":"dark"}""", service)).Result);
        Assert.NotNull(service.Saved);
        Assert.Equal(3, service.Saved.AuthProtection.RequestsPerMinute);
        Assert.Equal(2, service.Saved.AuthProtection.MaxFailedAttempts);
    }

    [Fact]
    public async Task FullPut_RejectsAnOutOfRangeAuthProtectionLimit_WithoutSaving()
    {
        StubSettingsService service = new(new AppSettings());

        var result = await SaveFull(
            """{"language":"de","theme":"dark","authProtection":{"requestsPerMinute":0,"maxFailedAttempts":5}}""",
            service);

        Assert.IsType<ValidationProblem>(result.Result);
        Assert.Null(service.Saved);
    }

    [Theory]
    [InlineData(SizeUnitSystem.Decimal)]
    [InlineData(SizeUnitSystem.Binary)]
    public async Task SaveGeneralSettings_SavesSizeUnitsAndPreservesThemWhenOmitted(SizeUnitSystem units)
    {
        StubSettingsService service = new(new AppSettings());
        Assert.IsType<NoContent>((await SaveGeneral(new() { SizeUnitSystem = units }, service)).Result);
        Assert.Equal(units, service.Saved!.SizeUnitSystem);
        Assert.IsType<NoContent>((await SaveGeneral(new() { Theme = ThemeMode.Dark }, service)).Result);
        Assert.Equal(units, service.Saved!.SizeUnitSystem);
        var response = await Invoke<Ok<GeneralSettingsDto>>("GetGeneralSettingsAsync", service, CancellationToken.None);
        Assert.Equal(units, response.Value!.SizeUnitSystem);
        Assert.IsType<NoContent>((await SaveFull("""{"language":"en","theme":"dark"}""", service)).Result);
        Assert.Equal(units, service.Saved!.SizeUnitSystem);
    }

    [Fact]
    public async Task SaveGeneralSettings_RejectsUnknownSizeUnits()
    {
        StubSettingsService service = new(new AppSettings());
        var result = await SaveGeneral(new() { SizeUnitSystem = (SizeUnitSystem)99 }, service);
        var problem = Assert.IsType<ValidationProblem>(result.Result);
        Assert.Contains("sizeUnitSystem", problem.ProblemDetails.Errors.Keys);
        Assert.Null(service.Saved);
    }

    [Fact]
    public async Task DisplayFormats_DefaultToAuto_AndRoundTripWithoutResettingOnPartialUpdates()
    {
        AppSettings legacy = JsonSerializer.Deserialize<AppSettings>("{}")!;
        Assert.Equal(DateDisplayFormat.Auto, legacy.DateFormat);
        Assert.Equal(TimeDisplayFormat.Auto, legacy.TimeFormat);
        StubSettingsService service = new(legacy);
        Assert.IsType<NoContent>((await SaveGeneral(new()
        {
            DateFormat = DateDisplayFormat.YearMonthDay,
            TimeFormat = TimeDisplayFormat.Hour12
        }, service)).Result);
        Assert.IsType<NoContent>((await SaveGeneral(new() { Language = AppLanguage.Fr }, service)).Result);
        Assert.IsType<NoContent>((await SaveFull("""{"language":"de","theme":"dark"}""", service)).Result);
        var response = await Invoke<Ok<GeneralSettingsDto>>("GetGeneralSettingsAsync", service, CancellationToken.None);
        Assert.Equal(DateDisplayFormat.YearMonthDay, response.Value!.DateFormat);
        Assert.Equal(TimeDisplayFormat.Hour12, response.Value.TimeFormat);
        AppSettings normalized = AppSettingsNormalizer.Normalize(service.Saved!);
        Assert.Equal(DateDisplayFormat.YearMonthDay, normalized.DateFormat);
        Assert.Equal(TimeDisplayFormat.Hour12, normalized.TimeFormat);
        Assert.IsType<NoContent>((await SaveGeneral(new()
        {
            DateFormat = DateDisplayFormat.Auto,
            TimeFormat = TimeDisplayFormat.Auto
        }, service)).Result);
        Assert.Equal(DateDisplayFormat.Auto, service.Saved!.DateFormat);
        Assert.Equal(TimeDisplayFormat.Auto, service.Saved.TimeFormat);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DisplayFormats_RejectUndefinedValues(bool dateFormat)
    {
        StubSettingsService service = new(new());
        var result = await SaveGeneral(new()
        {
            DateFormat = dateFormat ? (DateDisplayFormat)99 : DateDisplayFormat.Auto,
            TimeFormat = dateFormat ? TimeDisplayFormat.Auto : (TimeDisplayFormat)99
        }, service);
        var problem = Assert.IsType<ValidationProblem>(result.Result);
        Assert.Contains(dateFormat ? "dateFormat" : "timeFormat", problem.ProblemDetails.Errors.Keys);
        Assert.Null(service.Saved);
    }

    private static Task<Results<NoContent, ValidationProblem>> SaveGeneral(
        GeneralSettingsUpdateRequest request,
        ISettingsService service) =>
        Invoke<Results<NoContent, ValidationProblem>>("SaveGeneralSettingsAsync", request, service, CancellationToken.None);

    private static Task<Results<NoContent, ValidationProblem, ProblemHttpResult>> SaveFull(string json, ISettingsService service) =>
        Invoke<Results<NoContent, ValidationProblem, ProblemHttpResult>>(
            "SaveSettingsAsync", JsonSerializer.Deserialize<JsonElement>(json), service, new ActivityRegistry(new()), CancellationToken.None);

    private static Task<T> Invoke<T>(string method, params object[] arguments) =>
        (Task<T>)typeof(SettingsEndpoints).GetMethod(method, BindingFlags.NonPublic | BindingFlags.Static)!.Invoke(null, arguments)!;

    private sealed class StubSettingsService(AppSettings settings) : ISettingsService
    {
        public AppSettings? Saved { get; private set; }
        public Task<AppSettings> GetAsync(CancellationToken cancellationToken) => Task.FromResult(Saved ?? settings);
        public Task<AppSettings> SaveAsync(AppSettings value, CancellationToken cancellationToken)
        {
            Saved = value;
            return Task.FromResult(value);
        }
    }
}
