import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/session-provider";
import { SettingsProvider } from "@/components/settings-provider";
import { makeUser } from "@/test/users";

const nav = vi.hoisted(() => {
  const state = { pathname: "/dashboard/profile", params: {}, search: new URLSearchParams(), router: { push: () => {}, replace: () => {}, refresh: () => {}, back: () => {} } };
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

import ProfilePage from "./page";

const POLICY_UNMET = "La contraseña nueva no cumple los requisitos indicados.";
const UPDATED = "Contraseña actualizada. Las otras sesiones fueron revocadas.";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string) {
  return new Response(JSON.stringify({ title: detail, detail, status }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: string };
let calls: Call[];
let configAnswer: () => Response;

const realFetch = globalThis.fetch;
const user = makeUser({ name: "Ana Pérez", email: "ana@example.test" });

function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body as string | undefined };
    calls.push(call);
    if (call.url === "/api/backend/v1/users/me" && call.method === "GET") return json(user);
    if (call.url === "/api/backend/v1/settings/public") return json({ displayName: "Hachikapp", logoUrl: "", defaultLocale: "es" });
    if (call.url === "/api/backend/v1/public/config" && call.method === "GET") return configAnswer();
    if (call.url.startsWith("/api/backend/v1/users/me/sessions")) return json({ data: [], hasNext: false, nextCursor: "" });
    if (call.url === "/api/backend/v1/users/me/password" && call.method === "PUT") return new Response(null, { status: 204 });
    return problem(404, "The requested resource was not found");
  }) as unknown as typeof fetch;
  render(<SessionProvider><SettingsProvider><ProfilePage /></SettingsProvider></SessionProvider>);
}

const configLoaded = () => waitFor(() => expect(calls.some((call) => call.url === "/api/backend/v1/public/config")).toBe(true));
const passwordCalls = () => calls.filter((call) => call.url === "/api/backend/v1/users/me/password");

async function changePassword(newPassword: string) {
  await screen.findByRole("heading", { name: "Ana Pérez" });
  await userEvent.type(screen.getByLabelText("Contraseña actual"), "Clave-actual-2025");
  await userEvent.type(screen.getByLabelText("Nueva contraseña"), newPassword);
  await userEvent.type(screen.getByLabelText("Confirmar contraseña"), newPassword);
  await userEvent.click(screen.getByRole("button", { name: "Actualizar contraseña" }));
}

function config(passwordMinLength: unknown) {
  return json({ signupEnabled: false, passwordMinLength });
}

describe("ProfilePage password change", () => {
  beforeEach(() => {
    calls = [];
    configAnswer = () => config(20);
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("shows the live minimum from the public config in the guide and the native limits", async () => {
    renderPage();
    expect(await screen.findByText("Entre 20 y 128 caracteres")).toBeInTheDocument();
    expect(screen.getByLabelText("Nueva contraseña")).toHaveAttribute("minlength", "20");
    expect(screen.getByLabelText("Confirmar contraseña")).toHaveAttribute("minlength", "20");
  });

  it("rejects a password under the live minimum before sending it", async () => {
    renderPage();
    await screen.findByText("Entre 20 y 128 caracteres");
    // 19 characters: enough for the default of 8, short for the live 20.
    await changePassword("Huellas-Felices-202");
    expect(await screen.findByText(POLICY_UNMET)).toBeInTheDocument();
    expect(passwordCalls()).toHaveLength(0);
  });

  it("sends a password at the live minimum", async () => {
    renderPage();
    await screen.findByText("Entre 20 y 128 caracteres");
    await changePassword("Huellas-Felices-2026");
    expect(await screen.findByText(UPDATED)).toBeInTheDocument();
    expect(JSON.parse(passwordCalls()[0].body ?? "")).toEqual({ currentPassword: "Clave-actual-2025", newPassword: "Huellas-Felices-2026" });
  });

  const fallbacks: Array<[string, () => Response]> = [
    ["cannot be read", () => problem(503, "Service unavailable")],
    ["has no minimum", () => json({ signupEnabled: false })],
    ["has a minimum that is not a number", () => config("12")],
  ];
  for (const [label, answer] of fallbacks) {
    it(`falls back to 8 when the config ${label}: rejects 7 characters`, async () => {
      configAnswer = answer;
      renderPage();
      await configLoaded();
      expect(await screen.findByText("Entre 8 y 128 caracteres")).toBeInTheDocument();
      expect(screen.getByLabelText("Nueva contraseña")).toHaveAttribute("minlength", "8");
      await changePassword("Huella7");
      expect(await screen.findByText(POLICY_UNMET)).toBeInTheDocument();
      expect(passwordCalls()).toHaveLength(0);
    });

    it(`falls back to 8 when the config ${label}: accepts 8 characters`, async () => {
      configAnswer = answer;
      renderPage();
      await configLoaded();
      await changePassword("Huellas8");
      expect(await screen.findByText(UPDATED)).toBeInTheDocument();
      expect(passwordCalls()).toHaveLength(1);
    });
  }
});
