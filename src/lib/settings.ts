import type { AppSettings, PersonalPreferences, PublicSettings, ThemePreference } from "@/lib/types";

export const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  displayName: "Hachikapp",
  logoUrl: "",
  defaultLocale: "es",
};

export const ALLOWED_LOCALES = ["es", "en", "es-CL", "en-US"] as const;

export const DEFAULT_PREFERENCES: PersonalPreferences = {
  theme: "system",
  locale: "",
  timeZone: "",
};

/** Minimum password length when Ajustes has none or it cannot be read; also the lowest allowed. */
export const DEFAULT_PASSWORD_MIN_LENGTH = 8;
export const MAX_PASSWORD_MIN_LENGTH = 64;
export const PASSWORD_MIN_LENGTH_ERROR = `Usa un número entero entre ${DEFAULT_PASSWORD_MIN_LENGTH} y ${MAX_PASSWORD_MIN_LENGTH}.`;

export const PREFERENCES_STORAGE_KEY = "base-console.preferences";

export function emptyAppSettings(): AppSettings {
  return { ...DEFAULT_PUBLIC_SETTINGS, version: 1, signupEnabled: false, passwordMinLength: DEFAULT_PASSWORD_MIN_LENGTH };
}

type EditableSettings = Pick<AppSettings, "displayName" | "logoUrl" | "defaultLocale" | "signupEnabled">;

export function settingsEqual(a: EditableSettings, b: EditableSettings): boolean {
  return a.displayName === b.displayName
    && a.logoUrl === b.logoUrl
    && a.defaultLocale === b.defaultLocale
    && a.signupEnabled === b.signupEnabled;
}

export function isAllowedLocale(locale: string): boolean {
  return (ALLOWED_LOCALES as readonly string[]).includes(locale);
}

export function isAllowedLogoUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
    return false;
  }
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateSettingsDraft(draft: Pick<AppSettings, "displayName" | "logoUrl" | "defaultLocale">): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = draft.displayName.trim();
  if (!name) errors.displayName = "El nombre visible es obligatorio.";
  else if (name.length > 80) errors.displayName = "El nombre no puede superar 80 caracteres.";
  if (!isAllowedLogoUrl(draft.logoUrl)) errors.logoUrl = "Usa una URL https o una ruta que empiece por /.";
  if (!isAllowedLocale(draft.defaultLocale)) errors.defaultLocale = "El idioma no está soportado.";
  return errors;
}

/**
 * A minimum password length received from the API: a JSON integer from 8 to 64, else 8. Covers a
 * backend that predates the setting (key missing) as well as a malformed value.
 */
export function readPasswordMinLength(value: unknown): number {
  const valid = typeof value === "number" && Number.isInteger(value) && value >= DEFAULT_PASSWORD_MIN_LENGTH && value <= MAX_PASSWORD_MIN_LENGTH;
  return valid ? value : DEFAULT_PASSWORD_MIN_LENGTH;
}

/** The minimum password length typed in Ajustes: a whole number from 8 to 64, else null. */
export function parsePasswordMinLength(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= DEFAULT_PASSWORD_MIN_LENGTH && value <= MAX_PASSWORD_MIN_LENGTH ? value : null;
}

export function parsePreferences(raw: string | null): PersonalPreferences {
  if (!raw) return { ...DEFAULT_PREFERENCES };
  try {
    const parsed = JSON.parse(raw) as Partial<PersonalPreferences>;
    const theme: ThemePreference = parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system"
      ? parsed.theme
      : "system";
    const locale = typeof parsed.locale === "string" && (parsed.locale === "" || isAllowedLocale(parsed.locale))
      ? parsed.locale
      : "";
    const timeZone = typeof parsed.timeZone === "string" ? parsed.timeZone : "";
    return { theme, locale, timeZone };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function resolveTheme(theme: ThemePreference, prefersDark: boolean): "light" | "dark" {
  if (theme === "system") return prefersDark ? "dark" : "light";
  return theme;
}

export function resolveLocale(preferences: PersonalPreferences, settings: PublicSettings): string {
  return preferences.locale || settings.defaultLocale || DEFAULT_PUBLIC_SETTINGS.defaultLocale;
}

export function splitBrandName(name: string): { lead: string; accent: string } {
  const trimmed = name.trim() || DEFAULT_PUBLIC_SETTINGS.displayName;
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return { lead: parts[0], accent: "" };
  return { lead: parts.slice(0, -1).join(" "), accent: parts.at(-1) || "" };
}
