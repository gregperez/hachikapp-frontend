import { api, dataOf } from "@/lib/api";
import type { AccountType, ApiEnvelope } from "@/lib/types";

/**
 * Public account calls: self-registration ("Crear cuenta"), email verification and
 * password recovery. None needs a session. Tokens only travel in request bodies.
 */

export type PublicConfig = { signupEnabled: boolean };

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

/** Feature switches the pages need before login. Any failure hides signup. */
export async function getPublicConfig(): Promise<PublicConfig> {
  try {
    const config = dataOf(await api<ApiEnvelope<Partial<PublicConfig> | null>>("v1/public/config"));
    return { signupEnabled: config?.signupEnabled === true };
  } catch {
    return { signupEnabled: false };
  }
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
