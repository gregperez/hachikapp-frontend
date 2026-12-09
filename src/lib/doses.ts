import { api, dataOf } from "@/lib/api";
import type { ApiEnvelope, DoseKind, Vaccine, VaccineInput, VaccinePeriodKind } from "@/lib/types";

export type { DoseKind } from "@/lib/types";

const SANTIAGO_TZ = "America/Santiago";
const DUE_SOON_WINDOW_DAYS = 14;
const DAY_MS = 86_400_000;

export type DoseCatalogEntry = { name: string; periodKind: VaccinePeriodKind; periodValue?: number };

export const VACCINE_CATALOG: Record<"dog" | "cat", Array<{ name: string; periodKind: "yearly" }>> = {
  dog: [
    { name: "Antirrábica", periodKind: "yearly" },
    { name: "Óctuple", periodKind: "yearly" },
    { name: "Séxtuple", periodKind: "yearly" },
    { name: "KC (tos de las perreras)", periodKind: "yearly" },
  ],
  cat: [
    { name: "Antirrábica", periodKind: "yearly" },
    { name: "Triple felina", periodKind: "yearly" },
    { name: "Leucemia felina", periodKind: "yearly" },
  ],
};

/** Generic products (no brands) with a usual period; a suggestion, not a veterinary prescription. */
const DEWORMERS: Array<{ name: string; periodKind: "months"; periodValue: number }> = [
  { name: "Antiparasitario interno (comprimido o jarabe)", periodKind: "months", periodValue: 3 },
  { name: "Antiparasitario externo (pipeta o comprimido)", periodKind: "months", periodValue: 1 },
  { name: "Collar antipulgas y garrapatas", periodKind: "months", periodValue: 6 },
  { name: "Interno y externo combinado", periodKind: "months", periodValue: 1 },
];

export const DEWORMER_CATALOG: Record<"dog" | "cat", Array<{ name: string; periodKind: "months"; periodValue: number }>> = {
  dog: DEWORMERS,
  cat: DEWORMERS,
};

/** The suggested names for a species ("dog" or "cat"); any other species only gets the free text option. */
export function catalogFor(kind: DoseKind, species: string): DoseCatalogEntry[] {
  if (species !== "dog" && species !== "cat") return [];
  return kind === "deworming" ? DEWORMER_CATALOG[species] : VACCINE_CATALOG[species];
}

/** Periods each kind accepts, in display order: a deworming always repeats. */
export const DOSE_PERIOD_KINDS: Record<DoseKind, VaccinePeriodKind[]> = {
  vaccine: ["single", "weeks", "months", "yearly"],
  deworming: ["weeks", "months", "yearly"],
};

/** Only vaccines carry a certificate; a deworming has a photo only. */
export function hasCertificate(kind: DoseKind): boolean {
  return kind === "vaccine";
}

/** "YYYY-MM-DD" as a UTC timestamp at midnight, so day arithmetic never drifts with the local zone. */
function parseDay(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return Date.UTC(year, month - 1, date);
}

function formatDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Adds months capping the day to the last day of the target month (as the backend does). */
function addMonthsClamped(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const total = month - 1 + months;
  const targetYear = year + Math.floor(total / 12);
  const targetMonth = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return formatDay(Date.UTC(targetYear, targetMonth, Math.min(date, lastDay)));
}

export function computeNextDue(appliedOn: string, kind: VaccinePeriodKind, value?: number): string | null {
  switch (kind) {
    case "weeks":
      return value == null ? null : formatDay(parseDay(appliedOn) + 7 * value * DAY_MS);
    case "months":
      return value == null ? null : addMonthsClamped(appliedOn, value);
    case "yearly":
      return addMonthsClamped(appliedOn, 12);
    default:
      return null;
  }
}

/** Today's calendar date in Chile, as "YYYY-MM-DD". */
export function todayInSantiago(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: SANTIAGO_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function plural(count: number): string {
  return count === 1 ? "1 día" : `${count} días`;
}

/** Badge text of a dose. `today` is a "YYYY-MM-DD" string (default: today in Santiago) or a Date. */
export function doseStatusLabel(v: Pick<Vaccine, "status" | "nextDueOn">, today: string | Date = todayInSantiago()): string {
  if (v.status === "superseded") return "";
  if (v.status === "single") return "Dosis única";
  if (!v.nextDueOn) return "Al día";
  const day = typeof today === "string" ? today : todayInSantiago(today);
  const diff = Math.round((parseDay(v.nextDueOn) - parseDay(day)) / DAY_MS);
  if (diff < 0) return `Vencida hace ${plural(-diff)}`;
  if (diff === 0) return "Vence hoy";
  if (diff <= DUE_SOON_WINDOW_DAYS) return `Vence en ${plural(diff)}`;
  return "Al día";
}

export function seriesKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Groups doses of the same vaccine or product: groups by latest dose (newest first), history newest first. */
export function groupBySeries(list: Vaccine[]): Array<{ latest: Vaccine; history: Vaccine[] }> {
  const groups = new Map<string, Vaccine[]>();
  for (const vaccine of list) {
    const key = seriesKey(vaccine.name);
    groups.set(key, [...(groups.get(key) ?? []), vaccine]);
  }
  const newestFirst = (a: Vaccine, b: Vaccine) => (a.appliedOn < b.appliedOn ? 1 : a.appliedOn > b.appliedOn ? -1 : 0);
  return Array.from(groups.values())
    .map((doses) => {
      const sorted = [...doses].sort(newestFirst);
      return { latest: sorted[0], history: sorted.slice(1) };
    })
    .sort((a, b) => newestFirst(a.latest, b.latest));
}

/** The route segment of a kind: /v1/pets/{id}/vaccines or /v1/pets/{id}/dewormings (also under /v1/shared). */
export function doseSegment(kind: DoseKind): string {
  return kind === "deworming" ? "dewormings" : "vaccines";
}

function dosesPath(kind: DoseKind, petId: string): string {
  return `v1/pets/${encodeURIComponent(petId)}/${doseSegment(kind)}`;
}

function dosePath(kind: DoseKind, petId: string, id: string): string {
  return `${dosesPath(kind, petId)}/${encodeURIComponent(id)}`;
}

export async function listDoses(kind: DoseKind, petId: string): Promise<Vaccine[]> {
  return dataOf(await api<ApiEnvelope<Vaccine[]>>(dosesPath(kind, petId)));
}

export async function createDose(kind: DoseKind, petId: string, input: VaccineInput): Promise<Vaccine> {
  return dataOf(await api<ApiEnvelope<Vaccine>>(dosesPath(kind, petId), { method: "POST", body: JSON.stringify(input) }));
}

export async function updateDose(kind: DoseKind, petId: string, id: string, input: VaccineInput): Promise<Vaccine> {
  return dataOf(await api<ApiEnvelope<Vaccine>>(dosePath(kind, petId, id), { method: "PUT", body: JSON.stringify(input) }));
}

export async function deleteDose(kind: DoseKind, petId: string, id: string): Promise<void> {
  await api<unknown>(dosePath(kind, petId, id), { method: "DELETE" });
}

/** "certificate" exists for vaccines only. */
export type DoseFileKind = "photo" | "certificate";

export async function uploadDoseFile(kind: DoseKind, petId: string, id: string, file: DoseFileKind, body: Blob & { name?: string }): Promise<void> {
  const headers: Record<string, string> = { "X-Filename": encodeURIComponent(body.name || file) };
  if (body.type) headers["Content-Type"] = body.type;
  await api<unknown>(`${dosePath(kind, petId, id)}/${file}`, { method: "PUT", body, headers });
}

export async function deleteDoseFile(kind: DoseKind, petId: string, id: string, file: DoseFileKind): Promise<void> {
  await api<unknown>(`${dosePath(kind, petId, id)}/${file}`, { method: "DELETE" });
}

export function doseFileUrl(kind: DoseKind, petId: string, id: string, file: DoseFileKind): string {
  return `/api/backend/${dosePath(kind, petId, id)}/${file}`;
}

export function doseCalendarUrl(kind: DoseKind, petId: string, id: string): string {
  return `/api/backend/${dosePath(kind, petId, id)}/calendar.ics`;
}
