import { afterEach, describe, expect, it, vi } from "vitest";
import {
  forgotPassword,
  getPublicConfig,
  resendVerification,
  resetPassword,
  signup,
  verifyEmail,
} from "@/lib/account";
import { ApiError } from "@/lib/api";

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const accepted = { status: 202, message: "Si el correo es válido, te enviamos instrucciones.", data: null };

function lastCall(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return { url, method: init.method ?? "GET", body: init.body === undefined ? undefined : JSON.parse(init.body as string) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getPublicConfig", () => {
  it("reads the public switches with GET", async () => {
    const fetchMock = stubFetch(200, { status: 200, message: "Ok", data: { signupEnabled: true, passwordMinLength: 12 } });
    expect(await getPublicConfig()).toEqual({ signupEnabled: true, passwordMinLength: 12 });
    expect(lastCall(fetchMock)).toEqual({ url: "/api/backend/v1/public/config", method: "GET", body: undefined });
  });

  it("reports signup disabled when the backend says so", async () => {
    stubFetch(200, { status: 200, message: "Ok", data: { signupEnabled: false, passwordMinLength: 8 } });
    expect(await getPublicConfig()).toEqual({ signupEnabled: false, passwordMinLength: 8 });
  });

  it("treats any failure as signup disabled with the default minimum of 8", async () => {
    stubFetch(500, { title: "Internal", status: 500 });
    expect(await getPublicConfig()).toEqual({ signupEnabled: false, passwordMinLength: 8 });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network down")));
    expect(await getPublicConfig()).toEqual({ signupEnabled: false, passwordMinLength: 8 });
  });

  it("only enables signup on a literal true", async () => {
    stubFetch(200, { status: 200, message: "Ok", data: { signupEnabled: "yes" } });
    expect(await getPublicConfig()).toEqual({ signupEnabled: false, passwordMinLength: 8 });
    stubFetch(200, null);
    expect(await getPublicConfig()).toEqual({ signupEnabled: false, passwordMinLength: 8 });
  });

  it("uses 8 when the minimum is missing, not a whole number or out of 8-64", async () => {
    for (const passwordMinLength of [undefined, null, "12", 12.5, 7, 65, true]) {
      stubFetch(200, { status: 200, message: "Ok", data: { signupEnabled: true, passwordMinLength } });
      expect(await getPublicConfig()).toEqual({ signupEnabled: true, passwordMinLength: 8 });
    }
    stubFetch(200, { status: 200, message: "Ok", data: { signupEnabled: true, passwordMinLength: 64 } });
    expect(await getPublicConfig()).toEqual({ signupEnabled: true, passwordMinLength: 64 });
  });
});

describe("signup", () => {
  it("posts an owner account without professional fields", async () => {
    const fetchMock = stubFetch(202, accepted);
    await signup({ name: "Ana Pérez", email: "ana@example.test", password: "Huellas-Felices-2026", accountType: "owner" });
    expect(lastCall(fetchMock)).toEqual({
      url: "/api/backend/v1/auth/signup",
      method: "POST",
      body: { name: "Ana Pérez", email: "ana@example.test", password: "Huellas-Felices-2026", accountType: "owner" },
    });
  });

  it("posts a vet account with its professional name and clinic", async () => {
    const fetchMock = stubFetch(202, accepted);
    await signup({
      name: "Vera Ruiz",
      email: "vera@example.test",
      password: "Huellas-Felices-2026",
      accountType: "vet",
      professionalName: "Dra. Vera Ruiz",
      clinic: "Clínica Sur",
    });
    expect(lastCall(fetchMock).body).toEqual({
      name: "Vera Ruiz",
      email: "vera@example.test",
      password: "Huellas-Felices-2026",
      accountType: "vet",
      professionalName: "Dra. Vera Ruiz",
      clinic: "Clínica Sur",
    });
  });

  it("drops professional fields for non-vet accounts", async () => {
    const fetchMock = stubFetch(202, accepted);
    await signup({ name: "Leo", email: "leo@example.test", password: "Huellas-Felices-2026", accountType: "walker", professionalName: "x", clinic: "y" });
    expect(lastCall(fetchMock).body).toEqual({ name: "Leo", email: "leo@example.test", password: "Huellas-Felices-2026", accountType: "walker" });
  });

  it("rejects with the API error on 422", async () => {
    stubFetch(422, { title: "Validation failed", status: 422, code: "VALIDATION_ERROR", detail: "Request contains invalid fields", errors: [{ field: "Email", code: "email" }] });
    let caught: unknown;
    try {
      await signup({ name: "Ana", email: "no", password: "Huellas-Felices-2026", accountType: "owner" });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(422);
  });
});

describe("token and email routes", () => {
  it("verifies an email with the token in the body", async () => {
    const fetchMock = stubFetch(204, null);
    await verifyEmail("tok-verify-example");
    expect(lastCall(fetchMock)).toEqual({ url: "/api/backend/v1/auth/verify-email", method: "POST", body: { token: "tok-verify-example" } });
  });

  it("asks for a new verification email", async () => {
    const fetchMock = stubFetch(202, accepted);
    await resendVerification("ana@example.test");
    expect(lastCall(fetchMock)).toEqual({ url: "/api/backend/v1/auth/resend-verification", method: "POST", body: { email: "ana@example.test" } });
  });

  it("asks for a password reset email", async () => {
    const fetchMock = stubFetch(202, accepted);
    await forgotPassword("ana@example.test");
    expect(lastCall(fetchMock)).toEqual({ url: "/api/backend/v1/auth/forgot-password", method: "POST", body: { email: "ana@example.test" } });
  });

  it("resets the password with the token in the body", async () => {
    const fetchMock = stubFetch(204, null);
    await resetPassword("tok-reset-example", "Huellas-Felices-2026");
    expect(lastCall(fetchMock)).toEqual({
      url: "/api/backend/v1/auth/reset-password",
      method: "POST",
      body: { token: "tok-reset-example", password: "Huellas-Felices-2026" },
    });
  });
});
