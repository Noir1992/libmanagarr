namespace LibManagarr.Api.Models;

public static class AccentColors
{
    public const string Blue = "Blue";
    public const string Violet = "Violet";
    public const string Teal = "Teal";
    public const string Green = "Green";
    public const string Pink = "Pink";
    public const string Default = Blue;

    public static bool IsValid(string? value) => value is Blue or Violet or Teal or Green or Pink;
}
