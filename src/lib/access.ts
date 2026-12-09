import { useSession } from "@/components/session-provider";
import { api, ApiError, dataOf } from "@/lib/api";
import type {
  AccessEntry,
  AccountType,
  ApiEnvelope,
  Comment,
  ConsultationAttachment,
  CursorPage,
  DoseKind,
  SharedPet,
  SharedConsultation,
  SharedConsultationInput,
  SharedHistoryEntry,
  SharedPetSummary,
  SharedVaccine,
  SharedVaccineInput,
  User,
} from "@/lib/types";
import { doseSegment, type DoseFileKind } from "@/lib/doses";
import { attachmentPath, consultationPath, historyBase, historyPath, postAttachment } from "@/lib/history";
import type { VaccineFileKind } from "@/lib/vaccines";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const id = encodeURIComponent;

function post(body?: unknown): RequestInit {
  return body === undefined ? { method: "POST" } : { method: "POST", body: JSON.stringify(body) };
}

// --- Owner: who has access to a pet ---

export async function listAccess(petId: string): Promise<AccessEntry[]> {
  return dataOf(await api<ApiEnvelope<AccessEntry[]>>(`v1/pets/${id(petId)}/access`));
}

/** Approves or rejects a vet's pending request. */
export async function decideAccess(accessId: string, approve: boolean): Promise<void> {
  await api<unknown>(`v1/access/${id(accessId)}/${approve ? "approve" : "reject"}`, post());
}

export async function revokeAccess(accessId: string): Promise<void> {
  await api<unknown>(`v1/access/${id(accessId)}`, { method: "DELETE" });
}

export async function inviteWalker(petId: string, email: string): Promise<void> {
  await api<unknown>(`v1/pets/${id(petId)}/access/walkers`, post({ email }));
}

export async function listComments(petId: string): Promise<Comment[]> {
  return dataOf(await api<ApiEnvelope<Comment[]>>(`v1/pets/${id(petId)}/comments`));
}

// --- Vet: request access (the answer never reveals whether a pet matched) ---

type RequestAck = { message: string };

/**
 * True when an access request most likely never reached the backend or was
 * refused for reasons unrelated to the pet (network, 5xx, 401, 403). Those are
 * reported as errors; every other answer gets the neutral acknowledgement so
 * the outcome never reveals whether a pet matched.
 */
export function requestNotSent(caught: unknown): boolean {
  if (!(caught instanceof ApiError)) return true;
  return caught.status === 0 || caught.status >= 500 || caught.status === 401 || caught.status === 403;
}

/** Returns the neutral acknowledgement message to show to the vet. */
export async function requestByChip(chip: string): Promise<string> {
  return dataOf(await api<ApiEnvelope<RequestAck>>("v1/access/requests/by-chip", post({ chip }))).message;
}

/** `code` is the tag code printed on the tag (the public profile does not expose the pet id). */
export async function requestByTag(code: string): Promise<string> {
  return dataOf(await api<ApiEnvelope<RequestAck>>("v1/access/requests/by-tag", post({ code }))).message;
}

// --- Vet and walker: shared pets ---

export async function listShared(): Promise<SharedPetSummary[]> {
  return dataOf(await api<ApiEnvelope<SharedPetSummary[]>>("v1/shared/pets"));
}

export async function getSharedPet(petId: string): Promise<SharedPet> {
  return dataOf(await api<ApiEnvelope<SharedPet>>(`v1/shared/pets/${id(petId)}`));
}

export async function postComment(petId: string, body: string): Promise<void> {
  await api<unknown>(`v1/shared/pets/${id(petId)}/comments`, post({ body }));
}

// --- Vet: vaccines and dewormings of a shared pet ---

function sharedDosesPath(kind: DoseKind, petId: string): string {
  return `v1/shared/pets/${id(petId)}/${doseSegment(kind)}`;
}

export async function listSharedDoses(kind: DoseKind, petId: string): Promise<SharedVaccine[]> {
  return dataOf(await api<ApiEnvelope<SharedVaccine[]>>(sharedDosesPath(kind, petId)));
}

export async function createSharedDose(kind: DoseKind, petId: string, input: SharedVaccineInput): Promise<SharedVaccine> {
  return dataOf(await api<ApiEnvelope<SharedVaccine>>(sharedDosesPath(kind, petId), post(input)));
}

export async function updateSharedDose(kind: DoseKind, petId: string, doseId: string, input: SharedVaccineInput): Promise<SharedVaccine> {
  return dataOf(
    await api<ApiEnvelope<SharedVaccine>>(`${sharedDosesPath(kind, petId)}/${id(doseId)}`, { method: "PUT", body: JSON.stringify(input) }),
  );
}

export async function deleteSharedDose(kind: DoseKind, petId: string, doseId: string): Promise<void> {
  await api<unknown>(`${sharedDosesPath(kind, petId)}/${id(doseId)}`, { method: "DELETE" });
}

export async function uploadSharedDoseFile(
  kind: DoseKind,
  petId: string,
  doseId: string,
  file: DoseFileKind,
  body: Blob & { name?: string },
): Promise<void> {
  const headers: Record<string, string> = { "X-Filename": encodeURIComponent(body.name || file) };
  if (body.type) headers["Content-Type"] = body.type;
  await api<unknown>(`${sharedDosesPath(kind, petId)}/${id(doseId)}/${file}`, { method: "PUT", body, headers });
}

export function sharedDoseFileUrl(kind: DoseKind, petId: string, doseId: string, file: DoseFileKind): string {
  return `/api/backend/${sharedDosesPath(kind, petId)}/${id(doseId)}/${file}`;
}

export async function listSharedVaccines(petId: string): Promise<SharedVaccine[]> {
  return listSharedDoses("vaccine", petId);
}

export async function createSharedVaccine(petId: string, input: SharedVaccineInput): Promise<SharedVaccine> {
  return createSharedDose("vaccine", petId, input);
}

export async function updateSharedVaccine(petId: string, vaccineId: string, input: SharedVaccineInput): Promise<SharedVaccine> {
  return updateSharedDose("vaccine", petId, vaccineId, input);
}

export async function deleteSharedVaccine(petId: string, vaccineId: string): Promise<void> {
  return deleteSharedDose("vaccine", petId, vaccineId);
}

export async function uploadSharedVaccineFile(
  petId: string,
  vaccineId: string,
  kind: VaccineFileKind,
  file: Blob & { name?: string },
): Promise<void> {
  return uploadSharedDoseFile("vaccine", petId, vaccineId, kind, file);
}

export function sharedVaccineFileUrl(petId: string, vaccineId: string, kind: VaccineFileKind): string {
  return sharedDoseFileUrl("vaccine", petId, vaccineId, kind);
}

// --- Vet: medical history of a shared pet (signed consultations; changes only on the ones the vet signed) ---

function sharedHistoryBase(petId: string): string {
  return historyBase(petId, true);
}

export async function listSharedHistory(petId: string, cursor?: string): Promise<CursorPage<SharedHistoryEntry>> {
  return dataOf(await api<ApiEnvelope<CursorPage<SharedHistoryEntry>>>(historyPath(sharedHistoryBase(petId), cursor)));
}

export async function createSharedConsultation(petId: string, input: SharedConsultationInput): Promise<SharedConsultation> {
  return dataOf(await api<ApiEnvelope<SharedConsultation>>(consultationPath(sharedHistoryBase(petId)), post(input)));
}

export async function updateSharedConsultation(petId: string, consultationId: string, input: SharedConsultationInput): Promise<SharedConsultation> {
  return dataOf(
    await api<ApiEnvelope<SharedConsultation>>(consultationPath(sharedHistoryBase(petId), consultationId), { method: "PUT", body: JSON.stringify(input) }),
  );
}

export async function deleteSharedConsultation(petId: string, consultationId: string): Promise<void> {
  await api<unknown>(consultationPath(sharedHistoryBase(petId), consultationId), { method: "DELETE" });
}

export async function uploadSharedAttachment(petId: string, consultationId: string, file: Blob & { name?: string }): Promise<ConsultationAttachment> {
  return postAttachment(attachmentPath(sharedHistoryBase(petId), consultationId), file);
}

export async function deleteSharedAttachment(petId: string, consultationId: string, attachmentId: string): Promise<void> {
  await api<unknown>(attachmentPath(sharedHistoryBase(petId), consultationId, attachmentId), { method: "DELETE" });
}

export function sharedAttachmentUrl(petId: string, consultationId: string, attachmentId: string): string {
  return `/api/backend/${attachmentPath(sharedHistoryBase(petId), consultationId, attachmentId)}`;
}

// --- Accounts ---

/** Public: a walker sets the password of the account created by the owner's invitation. */
export async function acceptInvitation(token: string, password: string): Promise<void> {
  await api<unknown>("v1/invitations/accept", post({ token, password }));
}

/** Admin: verify or suspend a vet (only vet accounts can be verified). */
export async function setVerification(userId: string, verified: boolean): Promise<void> {
  await api<unknown>(`v1/users/${id(userId)}/verification`, { method: "PUT", body: JSON.stringify({ verified }) });
}

// --- Owner-only pages: vets and walkers go to their own home ---

/** Where a vet or walker lands; null for owners (a user without accountType is an owner). */
export function homeForNonOwner(accountType?: AccountType | null): string | null {
  if (accountType === "vet") return "/dashboard/pacientes";
  if (accountType === "walker") return "/dashboard/paseos";
  return null;
}

/**
 * Inside SessionProvider: sends vets and walkers to their home. Returns true
 * only once the session is known to belong to an owner, so owner pages (and
 * their queries) never start for anyone else.
 */
export function useOwnerOnly(): boolean {
  const { user, loading } = useSession();
  const router = useRouter();
  const home = loading ? null : homeForNonOwner(user?.accountType);
  useEffect(() => {
    if (home) router.replace(home);
  }, [home, router]);
  return !loading && user !== null && home === null;
}

/**
 * Same rule for pages outside SessionProvider: reads v1/users/me itself and
 * fails open (anonymous or unreadable session renders the page). Pass
 * enabled=false to skip the check entirely.
 */
export function useOwnerOnlyStandalone(enabled = true): boolean {
  const router = useRouter();
  const [allowed, setAllowed] = useState(!enabled);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api<ApiEnvelope<User>>("v1/users/me")
      .then((envelope) => envelope?.data?.accountType)
      .catch(() => undefined)
      .then((accountType) => {
        if (cancelled) return;
        const home = homeForNonOwner(accountType);
        if (home) router.replace(home);
        else setAllowed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, router]);
  return allowed;
}
