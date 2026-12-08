import { api, dataOf } from "@/lib/api";
import type { ApiEnvelope, Vaccine, VaccineInput, VaccinePeriodKind } from "@/lib/types";

export const MAX_CERTIFICATE_BYTES = 5 * 1024 * 1024;

const SANTIAGO_TZ = "America/Santiago";
const DUE_SOON_WINDOW_DAYS = 14;
const DAY_MS = 86_400_000;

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

/** `today` is a "YYYY-MM-DD" string (default: today in Santiago) or a Date. */
export function vaccineStatusLabel(v: Pick<Vaccine, "status" | "nextDueOn">, today: string | Date = todayInSantiago()): string {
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

/** Groups doses of the same vaccine: groups by latest dose (newest first), history newest first. */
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

function vaccinesPath(petId: string): string {
  return `v1/pets/${encodeURIComponent(petId)}/vaccines`;
}

export async function listVaccines(petId: string): Promise<Vaccine[]> {
  return dataOf(await api<ApiEnvelope<Vaccine[]>>(vaccinesPath(petId)));
}

export async function createVaccine(petId: string, input: VaccineInput): Promise<Vaccine> {
  return dataOf(await api<ApiEnvelope<Vaccine>>(vaccinesPath(petId), { method: "POST", body: JSON.stringify(input) }));
}

export async function updateVaccine(petId: string, id: string, input: VaccineInput): Promise<Vaccine> {
  return dataOf(await api<ApiEnvelope<Vaccine>>(`${vaccinesPath(petId)}/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(input) }));
}

export async function deleteVaccine(petId: string, id: string): Promise<void> {
  await api<unknown>(`${vaccinesPath(petId)}/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export type VaccineFileKind = "photo" | "certificate";

export async function uploadVaccineFile(petId: string, id: string, kind: VaccineFileKind, file: Blob & { name?: string }): Promise<void> {
  const headers: Record<string, string> = { "X-Filename": encodeURIComponent(file.name || kind) };
  if (file.type) headers["Content-Type"] = file.type;
  await api<unknown>(`${vaccinesPath(petId)}/${encodeURIComponent(id)}/${kind}`, { method: "PUT", body: file, headers });
}

export async function deleteVaccineFile(petId: string, id: string, kind: VaccineFileKind): Promise<void> {
  await api<unknown>(`${vaccinesPath(petId)}/${encodeURIComponent(id)}/${kind}`, { method: "DELETE" });
}

export function vaccineFileUrl(petId: string, id: string, kind: VaccineFileKind): string {
  return `/api/backend/${vaccinesPath(petId)}/${encodeURIComponent(id)}/${kind}`;
}

export function vaccineCalendarUrl(petId: string, id: string): string {
  return `/api/backend/${vaccinesPath(petId)}/${encodeURIComponent(id)}/calendar.ics`;
}
