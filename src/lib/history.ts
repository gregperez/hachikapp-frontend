import { api, dataOf } from "@/lib/api";
import type {
  ApiEnvelope,
  Consultation,
  ConsultationAttachment,
  ConsultationInput,
  ConsultationKind,
  CursorPage,
  HistoryEntry,
} from "@/lib/types";

const SANTIAGO_TZ = "America/Santiago";

/** Backend limits of a consultation (domain/consultation.go). */
export const MAX_ATTACHMENTS = 10;
export const MAX_ATTACHMENT_PDF_BYTES = 5 * 1024 * 1024;
export const EARLIEST_CONSULTATION_YEAR = 1980;
export const WEIGHT_RANGE: [number, number] = [0.01, 150];
export const TEMPERATURE_RANGE: [number, number] = [30, 45];
/** Decimal places the backend keeps: weight numeric(5,2), temperature numeric(3,1). */
export const WEIGHT_DECIMALS = 2;
export const TEMPERATURE_DECIMALS = 1;

export const CONSULTATION_KINDS: Array<{ value: ConsultationKind; label: string }> = [
  { value: "control", label: "Control" },
  { value: "illness", label: "Enfermedad" },
  { value: "emergency", label: "Urgencia" },
  { value: "surgery", label: "Cirugía" },
  { value: "exams", label: "Exámenes" },
  { value: "dental", label: "Dental" },
  { value: "grooming", label: "Peluquería" },
];

export function consultationKindLabel(kind: ConsultationKind): string {
  return CONSULTATION_KINDS.find((entry) => entry.value === kind)?.label ?? kind;
}

/** The owner never edits a consultation a vet signed, even after that vet lost its access (locked is then false). */
export function ownerCanEdit(consultation: Consultation): boolean {
  return !consultation.recordedByLabel && !consultation.locked;
}

/** The backend says when the owner may delete: unsigned, or signed by a vet that lost its access. */
export function ownerCanDelete(consultation: Consultation): boolean {
  return consultation.deletable;
}

/** A decimal typed with a comma or a point; undefined when empty, NaN when it is not a number. */
export function parseDecimal(text: string): number | undefined {
  const value = text.trim();
  if (!value) return undefined;
  if (!/^\d+(?:[.,]\d+)?$/.test(value)) return Number.NaN;
  return Number(value.replace(",", "."));
}

/**
 * Checks a typed decimal (comma or point) against its range and decimal places:
 * "number" when it is not a number, "decimals" with too many places, "range" outside the range, null when fine or empty.
 */
export function validateDecimal(text: string, range: [number, number], maxDecimals: number): "number" | "decimals" | "range" | null {
  const value = parseDecimal(text);
  if (value === undefined) return null;
  if (Number.isNaN(value)) return "number";
  if ((text.trim().split(/[.,]/)[1]?.length ?? 0) > maxDecimals) return "decimals";
  return value >= range[0] && value <= range[1] ? null : "range";
}

export function formatDecimal(value: number): string {
  return value.toLocaleString("es-CL", { maximumFractionDigits: 2 });
}

/** Today ("YYYY-MM-DD") and the current minute ("HH:MM") in Chile. */
export function nowInSantiago(now: Date = new Date()): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SANTIAGO_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return { day: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}` };
}

/** Base of the owner's routes (v1/pets/{id}) or the vet's (v1/shared/pets/{id}). */
export function historyBase(petId: string, shared = false): string {
  return `v1/${shared ? "shared/" : ""}pets/${encodeURIComponent(petId)}`;
}

export function consultationPath(base: string, id?: string): string {
  return id === undefined ? `${base}/consultations` : `${base}/consultations/${encodeURIComponent(id)}`;
}

export function historyPath(base: string, cursor?: string): string {
  return cursor ? `${base}/history?cursor=${encodeURIComponent(cursor)}` : `${base}/history`;
}

export function attachmentPath(base: string, consultationId: string, attachmentId?: string): string {
  const files = `${consultationPath(base, consultationId)}/attachments`;
  return attachmentId === undefined ? files : `${files}/${encodeURIComponent(attachmentId)}`;
}

/** Sends one file as the multipart field "file" (201 with the attachment's metadata). */
export async function postAttachment(path: string, file: Blob & { name?: string }): Promise<ConsultationAttachment> {
  const body = new FormData();
  if (file.name) body.append("file", file, file.name);
  else body.append("file", file);
  return dataOf(await api<ApiEnvelope<ConsultationAttachment>>(path, { method: "POST", body }));
}

// --- Owner routes ---

/** One page of the pet's timeline, newest first; pass the previous page's nextCursor for the next one. */
export async function listHistory(petId: string, cursor?: string): Promise<CursorPage<HistoryEntry>> {
  return dataOf(await api<ApiEnvelope<CursorPage<HistoryEntry>>>(historyPath(historyBase(petId), cursor)));
}

export async function createConsultation(petId: string, input: ConsultationInput): Promise<Consultation> {
  return dataOf(await api<ApiEnvelope<Consultation>>(consultationPath(historyBase(petId)), { method: "POST", body: JSON.stringify(input) }));
}

export async function updateConsultation(petId: string, id: string, input: ConsultationInput): Promise<Consultation> {
  return dataOf(await api<ApiEnvelope<Consultation>>(consultationPath(historyBase(petId), id), { method: "PUT", body: JSON.stringify(input) }));
}

export async function deleteConsultation(petId: string, id: string): Promise<void> {
  await api<unknown>(consultationPath(historyBase(petId), id), { method: "DELETE" });
}

export async function uploadAttachment(petId: string, consultationId: string, file: Blob & { name?: string }): Promise<ConsultationAttachment> {
  return postAttachment(attachmentPath(historyBase(petId), consultationId), file);
}

export async function deleteAttachment(petId: string, consultationId: string, attachmentId: string): Promise<void> {
  await api<unknown>(attachmentPath(historyBase(petId), consultationId, attachmentId), { method: "DELETE" });
}

export function attachmentUrl(petId: string, consultationId: string, attachmentId: string): string {
  return `/api/backend/${attachmentPath(historyBase(petId), consultationId, attachmentId)}`;
}
