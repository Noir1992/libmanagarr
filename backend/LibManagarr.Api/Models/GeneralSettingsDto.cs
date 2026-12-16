namespace LibManagarr.Api.Models;

public sealed class GeneralSettingsDto
{
    public DateDisplayFormat DateFormat { get; set; } = DateDisplayFormat.Auto;

    public TimeDisplayFormat TimeFormat { get; set; } = TimeDisplayFormat.Auto;

    public AppLanguage Language { get; set; }

    public SizeUnitSystem SizeUnitSystem { get; set; } = SizeUnitSystem.Decimal;

    public string AccentColor { get; set; } = AccentColors.Default;

    public ThemeMode Theme { get; set; }

    public TitleSortingSettings TitleSorting { get; set; } = new();

    public AuthProtectionSettings AuthProtection { get; set; } = new();
}
