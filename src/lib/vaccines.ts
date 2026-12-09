import {
  createDose,
  deleteDose,
  deleteDoseFile,
  doseCalendarUrl,
  doseFileUrl,
  doseStatusLabel,
  listDoses,
  updateDose,
  uploadDoseFile,
  type DoseFileKind,
} from "@/lib/doses";
import type { Vaccine, VaccineInput } from "@/lib/types";

// The dose logic lives in lib/doses (shared with dewormings); these are the vaccine names the app already uses.
export { VACCINE_CATALOG, computeNextDue, groupBySeries, seriesKey, todayInSantiago } from "@/lib/doses";

export const MAX_CERTIFICATE_BYTES = 5 * 1024 * 1024;

export const vaccineStatusLabel = doseStatusLabel;

export async function listVaccines(petId: string): Promise<Vaccine[]> {
  return listDoses("vaccine", petId);
}

export async function createVaccine(petId: string, input: VaccineInput): Promise<Vaccine> {
  return createDose("vaccine", petId, input);
}

export async function updateVaccine(petId: string, id: string, input: VaccineInput): Promise<Vaccine> {
  return updateDose("vaccine", petId, id, input);
}

export async function deleteVaccine(petId: string, id: string): Promise<void> {
  return deleteDose("vaccine", petId, id);
}

export type VaccineFileKind = DoseFileKind;

export async function uploadVaccineFile(petId: string, id: string, kind: VaccineFileKind, file: Blob & { name?: string }): Promise<void> {
  return uploadDoseFile("vaccine", petId, id, kind, file);
}

export async function deleteVaccineFile(petId: string, id: string, kind: VaccineFileKind): Promise<void> {
  return deleteDoseFile("vaccine", petId, id, kind);
}

export function vaccineFileUrl(petId: string, id: string, kind: VaccineFileKind): string {
  return doseFileUrl("vaccine", petId, id, kind);
}

export function vaccineCalendarUrl(petId: string, id: string): string {
  return doseCalendarUrl("vaccine", petId, id);
}
