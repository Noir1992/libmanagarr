namespace LibManagarr.Api.Models;

public sealed class AppSettings
{
    public DateDisplayFormat DateFormat { get; set; } = DateDisplayFormat.Auto;

    public TimeDisplayFormat TimeFormat { get; set; } = TimeDisplayFormat.Auto;

    public AppLanguage Language { get; set; } = AppLanguage.En;

    public SizeUnitSystem SizeUnitSystem { get; set; } = SizeUnitSystem.Decimal;

    public string AccentColor { get; set; } = AccentColors.Default;

    public ThemeMode Theme { get; set; } = ThemeMode.System;

    public List<ArrInstanceSettings> SonarrInstances { get; set; } = [];

    public List<ArrInstanceSettings> RadarrInstances { get; set; } = [];

    public SeerrInstanceSettings? Seerr { get; set; }

    public List<SonarrInstanceSnapshot> SonarrSnapshots { get; set; } = [];

    public List<RadarrInstanceSnapshot> RadarrSnapshots { get; set; } = [];

    public List<LibraryFilterValues> LibraryFilterValues { get; set; } = [];

    public TitleSortingSettings TitleSorting { get; set; } = new();

    public LoggingSettings Logging { get; set; } = new();

    public AuthProtectionSettings AuthProtection { get; set; } = new();

    public SymlinkSettings Symlinks { get; set; } = new();
}
