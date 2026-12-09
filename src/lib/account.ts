import { api, dataOf } from "@/lib/api";
import { DEFAULT_PASSWORD_MIN_LENGTH, MAX_PASSWORD_MIN_LENGTH } from "@/lib/settings";
import type { AccountType, ApiEnvelope } from "@/lib/types";

/**
 * Public account calls: self-registration ("Crear cuenta"), email verification and
 * password recovery. None needs a session. Tokens only travel in request bodies.
 */

export type PublicConfig = {
  signupEnabled: boolean;
  /** Minimum length of a new password (Ajustes, 8-64). */
  passwordMinLength: number;
};

export type SignupInput = {
  name: string;
  email: string;
  password: string;
  accountType: AccountType;
  /** Only sent for a vet account. */
  professionalName?: string;
  /** Only sent for a vet account. */
  clinic?: string;
};

function post(body: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(body) };
}

/**
 * Settings the pages need before login. Any failure hides signup; a missing or unreadable
 * minimum gives 8 (the server applies the real one anyway).
 */
export async function getPublicConfig(): Promise<PublicConfig> {
  try {
    const config = dataOf(await api<ApiEnvelope<Partial<Record<keyof PublicConfig, unknown>> | null>>("v1/public/config"));
    return { signupEnabled: config?.signupEnabled === true, passwordMinLength: readPasswordMinLength(config?.passwordMinLength) };
  } catch {
    return { signupEnabled: false, passwordMinLength: DEFAULT_PASSWORD_MIN_LENGTH };
  }
}

function readPasswordMinLength(value: unknown): number {
  const valid = typeof value === "number" && Number.isInteger(value) && value >= DEFAULT_PASSWORD_MIN_LENGTH && value <= MAX_PASSWORD_MIN_LENGTH;
  return valid ? value : DEFAULT_PASSWORD_MIN_LENGTH;
}

/** The backend answers the same 202 whether or not the email already has an account. */
export async function signup(input: SignupInput): Promise<void> {
  const { name, email, password, accountType } = input;
  const body = accountType === "vet"
    ? { name, email, password, accountType, professionalName: input.professionalName, clinic: input.clinic }
    : { name, email, password, accountType };
  await api<unknown>("v1/auth/signup", post(body));
}

export async function verifyEmail(token: string): Promise<void> {
  await api<unknown>("v1/auth/verify-email", post({ token }));
}

export async function resendVerification(email: string): Promise<void> {
  await api<unknown>("v1/auth/resend-verification", post({ email }));
}

export async function forgotPassword(email: string): Promise<void> {
  await api<unknown>("v1/auth/forgot-password", post({ email }));
}

export async function resetPassword(token: string, password: string): Promise<void> {
  await api<unknown>("v1/auth/reset-password", post({ token, password }));
}
