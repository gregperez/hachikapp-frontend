import { useSession } from "@/components/session-provider";
import { api, ApiError, dataOf } from "@/lib/api";
import type {
  AccessEntry,
  AccountType,
  ApiEnvelope,
  Comment,
  SharedPet,
  SharedPetSummary,
  SharedVaccine,
  SharedVaccineInput,
  User,
} from "@/lib/types";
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

// --- Vet: vaccines of a shared pet ---

function sharedVaccinesPath(petId: string): string {
  return `v1/shared/pets/${id(petId)}/vaccines`;
}

export async function listSharedVaccines(petId: string): Promise<SharedVaccine[]> {
  return dataOf(await api<ApiEnvelope<SharedVaccine[]>>(sharedVaccinesPath(petId)));
}

export async function createSharedVaccine(petId: string, input: SharedVaccineInput): Promise<SharedVaccine> {
  return dataOf(await api<ApiEnvelope<SharedVaccine>>(sharedVaccinesPath(petId), post(input)));
}

export async function updateSharedVaccine(petId: string, vaccineId: string, input: SharedVaccineInput): Promise<SharedVaccine> {
  return dataOf(
    await api<ApiEnvelope<SharedVaccine>>(`${sharedVaccinesPath(petId)}/${id(vaccineId)}`, { method: "PUT", body: JSON.stringify(input) }),
  );
}

export async function deleteSharedVaccine(petId: string, vaccineId: string): Promise<void> {
  await api<unknown>(`${sharedVaccinesPath(petId)}/${id(vaccineId)}`, { method: "DELETE" });
}

export async function uploadSharedVaccineFile(
  petId: string,
  vaccineId: string,
  kind: VaccineFileKind,
  file: Blob & { name?: string },
): Promise<void> {
  const headers: Record<string, string> = { "X-Filename": encodeURIComponent(file.name || kind) };
  if (file.type) headers["Content-Type"] = file.type;
  await api<unknown>(`${sharedVaccinesPath(petId)}/${id(vaccineId)}/${kind}`, { method: "PUT", body: file, headers });
}

export function sharedVaccineFileUrl(petId: string, vaccineId: string, kind: VaccineFileKind): string {
  return `/api/backend/${sharedVaccinesPath(petId)}/${id(vaccineId)}/${kind}`;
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
