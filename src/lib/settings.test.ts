import { describe, expect, it } from "vitest";
import {
  DEFAULT_PUBLIC_SETTINGS,
  emptyAppSettings,
  isAllowedLogoUrl,
  parsePasswordMinLength,
  parsePreferences,
  readPasswordMinLength,
  resolveLocale,
  resolveTheme,
  settingsEqual,
  splitBrandName,
  validateSettingsDraft,
} from "@/lib/settings";

describe("validateSettingsDraft", () => {
  it("accepts defaults", () => {
    expect(validateSettingsDraft(DEFAULT_PUBLIC_SETTINGS)).toEqual({});
  });

  it("rejects empty names, bad logos and unknown locales", () => {
    expect(validateSettingsDraft({ displayName: "  ", logoUrl: "javascript:alert(1)", defaultLocale: "fr" })).toEqual({
      displayName: "El nombre visible es obligatorio.",
      logoUrl: "Usa una URL https o una ruta que empiece por /.",
      defaultLocale: "El idioma no está soportado.",
    });
  });
});

describe("isAllowedLogoUrl", () => {
  it("allows https and same-origin paths", () => {
    expect(isAllowedLogoUrl("https://cdn.example.com/logo.svg")).toBe(true);
    expect(isAllowedLogoUrl("/branding/logo.svg")).toBe(true);
    expect(isAllowedLogoUrl("http://cdn.example.com/logo.svg")).toBe(false);
    expect(isAllowedLogoUrl("//cdn.example.com/logo.svg")).toBe(false);
  });
});

describe("preferences and branding helpers", () => {
  it("parses stored preferences with fallbacks", () => {
    expect(parsePreferences(null)).toEqual({ theme: "system", locale: "", timeZone: "" });
    expect(parsePreferences(`{"theme":"dark","locale":"en","timeZone":"UTC"}`)).toEqual({
      theme: "dark",
      locale: "en",
      timeZone: "UTC",
    });
    expect(parsePreferences("{")).toEqual({ theme: "system", locale: "", timeZone: "" });
  });

  it("resolves theme, locale and brand split", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveLocale({ theme: "system", locale: "", timeZone: "" }, DEFAULT_PUBLIC_SETTINGS)).toBe("es");
    expect(splitBrandName("Acme Console")).toEqual({ lead: "Acme", accent: "Console" });
  });

  it("detects dirty settings", () => {
    expect(settingsEqual(emptyAppSettings(), { ...emptyAppSettings(), displayName: "Acme" })).toBe(false);
  });

  it("starts with public signup off and treats a toggle as a change", () => {
    const empty = emptyAppSettings();
    expect(empty.signupEnabled).toBe(false);
    expect(settingsEqual(empty, { ...empty })).toBe(true);
    expect(settingsEqual(empty, { ...empty, signupEnabled: true })).toBe(false);
  });
});

describe("parsePasswordMinLength", () => {
  it("starts empty settings at the default minimum of 8", () => {
    expect(emptyAppSettings().passwordMinLength).toBe(8);
  });

  it("accepts whole numbers from 8 to 64", () => {
    expect(parsePasswordMinLength("8")).toBe(8);
    expect(parsePasswordMinLength(" 12 ")).toBe(12);
    expect(parsePasswordMinLength("64")).toBe(64);
  });

  it("rejects values out of range or not whole numbers", () => {
    for (const text of ["7", "65", "0", "-8", "", "  ", "12.5", "1e1", "abc", "12a"]) {
      expect(parsePasswordMinLength(text)).toBeNull();
    }
  });
});

describe("readPasswordMinLength", () => {
  it("keeps a JSON integer from 8 to 64", () => {
    expect(readPasswordMinLength(8)).toBe(8);
    expect(readPasswordMinLength(64)).toBe(64);
  });

  it("gives 8 for a missing, malformed or out-of-range value", () => {
    for (const value of [undefined, null, "12", 12.5, 7, 65, true]) expect(readPasswordMinLength(value)).toBe(8);
  });
});
