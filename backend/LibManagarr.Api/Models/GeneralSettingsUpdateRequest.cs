namespace LibManagarr.Api.Models;

public sealed class GeneralSettingsUpdateRequest
{
    public DateDisplayFormat? DateFormat { get; set; }

    public TimeDisplayFormat? TimeFormat { get; set; }

    public AppLanguage Language { get; set; }

    public SizeUnitSystem? SizeUnitSystem { get; set; }

    public string? AccentColor { get; set; }

    public ThemeMode Theme { get; set; }

    public AuthProtectionSettings? AuthProtection { get; set; }

    [System.Text.Json.Serialization.JsonExtensionData]
    public Dictionary<string, System.Text.Json.JsonElement>? AdditionalProperties { get; set; }
}
