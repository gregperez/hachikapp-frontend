import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsProvider } from "@/components/settings-provider";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/login",
    params: {},
    search: new URLSearchParams(),
    router: { push: () => {}, replace: (_to: string) => {}, refresh: () => {}, back: () => {} },
  };
  // Also exposed globally so the suite can run where vi.mock is unavailable; harmless under vitest.
  (globalThis as { __nav?: unknown }).__nav = state;
  return state;
});

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useParams: () => nav.params,
  useSearchParams: () => nav.search,
  useRouter: () => nav.router,
}));

import LoginPage from "./page";

const PASSWORD = "Paseos-Largos-por-el-Parque-2026";
const RESEND = "Reenviar correo de verificación";
const NOT_VERIFIED_NEUTRAL = "Tu correo aún no está verificado. Revisa tu bandeja de entrada.";
const NOT_VERIFIED = () => problem(401, "Confirm your email address before signing in", "EMAIL_NOT_VERIFIED");

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string, code?: string) {
  return new Response(JSON.stringify({ title: detail, detail, status, code }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: string };
let calls: Call[];
let configAnswer: () => Response;
let loginAnswer: () => Response;
let resendAnswer: () => Response;
let replaced: string[];

const realFetch = globalThis.fetch;

async function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body as string | undefined };
    calls.push(call);
    if (call.url === "/api/backend/v1/settings/public") return json(200, { status: 200, message: "Ok", data: { displayName: "Hachikapp", logoUrl: "", defaultLocale: "es" } });
    if (call.url === "/api/backend/v1/public/config" && call.method === "GET") return configAnswer();
    if (call.url === "/api/backend/v1/auth/login" && call.method === "POST") return loginAnswer();
    if (call.url === "/api/backend/v1/auth/resend-verification" && call.method === "POST") return resendAnswer();
    return problem(404, "Not found");
  }) as unknown as typeof fetch;
  render(<SettingsProvider><LoginPage /></SettingsProvider>);
  await waitFor(() => expect(calls.some((call) => call.url === "/api/backend/v1/public/config")).toBe(true));
}

const callsTo = (route: string) => calls.filter((call) => call.url === `/api/backend/${route}`);

async function logIn(email = "ana@example.test", password = PASSWORD) {
  await userEvent.type(screen.getByLabelText("Correo electrónico"), email);
  await userEvent.type(screen.getByPlaceholderText("Ingresa tu contraseña"), password);
  await userEvent.click(screen.getByRole("button", { name: /Iniciar sesión/ }));
}

describe("LoginPage", () => {
  beforeEach(() => {
    calls = [];
    replaced = [];
    nav.router.replace = (to: string) => { replaced.push(to); };
    configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: true } });
    loginAnswer = () => new Response(null, { status: 204 });
    resendAnswer = () => json(202, { status: 202, message: "Si el correo es válido, te enviamos instrucciones.", data: null });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("links to the password recovery page", async () => {
    await renderPage();
    expect(screen.getByRole("link", { name: "Olvidé mi contraseña" })).toHaveAttribute("href", "/olvide-contrasena");
  });

  it("links to the signup page when signup is enabled", async () => {
    await renderPage();
    expect(await screen.findByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/registro");
  });

  it("hides Crear cuenta when signup is disabled", async () => {
    configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: false } });
    await renderPage();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(screen.queryByRole("link", { name: "Crear cuenta" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Olvidé mi contraseña" })).toBeInTheDocument();
  });

  it("hides Crear cuenta when the public config cannot be read", async () => {
    configAnswer = () => problem(500, "Internal");
    await renderPage();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(screen.queryByRole("link", { name: "Crear cuenta" })).not.toBeInTheDocument();
  });

  it("still logs in and goes to the dashboard", async () => {
    await renderPage();
    await logIn();
    await waitFor(() => expect(replaced).toEqual(["/dashboard"]));
    expect(JSON.parse(callsTo("v1/auth/login")[0].body as string)).toEqual({ email: "ana@example.test", password: PASSWORD });
  });

  it("keeps the generic error for wrong credentials, without a resend button", async () => {
    loginAnswer = () => problem(401, "Invalid credentials", "UNAUTHORIZED");
    await renderPage();
    await logIn();
    expect(await screen.findByText("Las credenciales no son válidas.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: RESEND })).not.toBeInTheDocument();
  });

  it("offers to resend the verification email on EMAIL_NOT_VERIFIED", async () => {
    loginAnswer = () => problem(401, "Confirm your email address before signing in", "EMAIL_NOT_VERIFIED");
    await renderPage();
    await logIn();
    expect(await screen.findByText("Confirma tu correo antes de iniciar sesión. Revisa el enlace que te enviamos.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: RESEND }));
    expect(await screen.findByText("Si el correo es válido, te enviamos un nuevo enlace.")).toBeInTheDocument();
    expect(callsTo("v1/auth/resend-verification")).toHaveLength(1);
    expect(JSON.parse(callsTo("v1/auth/resend-verification")[0].body as string)).toEqual({ email: "ana@example.test" });
    expect(replaced).toEqual([]);
  });

  it("explains a rate limited resend", async () => {
    loginAnswer = () => problem(401, "Confirm your email address before signing in", "EMAIL_NOT_VERIFIED");
    resendAnswer = () => problem(429, "Too many requests, try again later", "TOO_MANY_REQUESTS");
    await renderPage();
    await logIn();
    await userEvent.click(await screen.findByRole("button", { name: RESEND }));
    expect(await screen.findByText("Hiciste muchos intentos. Espera un momento e intenta de nuevo.")).toBeInTheDocument();
  });

  it("announces the resend notice", async () => {
    loginAnswer = NOT_VERIFIED;
    await renderPage();
    await logIn();
    await userEvent.click(await screen.findByRole("button", { name: RESEND }));
    await screen.findByText("Si el correo es válido, te enviamos un nuevo enlace.");
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toContain("Si el correo es válido, te enviamos un nuevo enlace.");
  });

  it("shows a neutral line and no resend button on EMAIL_NOT_VERIFIED while signup is disabled", async () => {
    configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: false } });
    loginAnswer = NOT_VERIFIED;
    await renderPage();
    await screen.findByText("El acceso está reservado a usuarios autorizados.");
    await logIn();
    expect(await screen.findByText(NOT_VERIFIED_NEUTRAL)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: RESEND })).not.toBeInTheDocument();
    expect(callsTo("v1/auth/resend-verification")).toHaveLength(0);
  });

  it("shows the neutral line, not a not-found error, when the resend answers 404", async () => {
    loginAnswer = NOT_VERIFIED;
    resendAnswer = () => problem(404, "The requested resource was not found", "NOT_FOUND");
    await renderPage();
    await logIn();
    await userEvent.click(await screen.findByRole("button", { name: RESEND }));
    expect(await screen.findByText(NOT_VERIFIED_NEUTRAL)).toBeInTheDocument();
    expect(screen.queryByText("No encontramos lo que buscabas.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: RESEND })).not.toBeInTheDocument();
  });

  it("drops the resend button when the next attempt fails for another reason", async () => {
    let answer = () => problem(401, "Confirm your email address before signing in", "EMAIL_NOT_VERIFIED");
    loginAnswer = () => answer();
    await renderPage();
    await logIn();
    await screen.findByRole("button", { name: RESEND });
    answer = () => problem(401, "Invalid credentials", "UNAUTHORIZED");
    await userEvent.click(screen.getByRole("button", { name: /Iniciar sesión/ }));
    await screen.findByText("Las credenciales no son válidas.");
    expect(screen.queryByRole("button", { name: RESEND })).not.toBeInTheDocument();
  });
});
