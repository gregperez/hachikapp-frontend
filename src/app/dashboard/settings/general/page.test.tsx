import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/session-provider";
import { SettingsProvider } from "@/components/settings-provider";
import { ENTITY_IDS, type AppSettings, type User } from "@/lib/types";
import { adminUser, makeUser, permission } from "@/test/users";

const nav = vi.hoisted(() => {
  const state = { pathname: "/dashboard/settings/general", params: {}, search: new URLSearchParams(), router: { push: () => {}, replace: () => {}, refresh: () => {}, back: () => {} } };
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

import GeneralSettingsPage from "./page";

const SIGNUP_LABEL = "Permitir que cualquiera cree su cuenta";
const RESEND_NOTE = "Sin un dominio verificado en Resend, solo recibe correos el dueño de la cuenta de Resend.";

const remoteSettings: AppSettings = {
  displayName: "Acme Console",
  logoUrl: "",
  defaultLocale: "en",
  version: 3,
  signupEnabled: false,
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string, extra: Record<string, unknown> = {}) {
  return new Response(JSON.stringify({ title: detail, detail, status, ...extra }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: string };
let calls: Call[];
let user: User;
let getAnswers: Array<() => Response>;
let putAnswer: () => Response;

const realFetch = globalThis.fetch;

function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body as string | undefined };
    calls.push(call);
    if (call.url === "/api/backend/v1/users/me") return json(user);
    if (call.url === "/api/backend/v1/settings/public") return json({ displayName: "Hachikapp", logoUrl: "", defaultLocale: "es" });
    if (call.url === "/api/backend/v1/settings" && call.method === "GET") {
      const next = getAnswers.length > 1 ? getAnswers.shift()! : getAnswers[0];
      return next();
    }
    if (call.url === "/api/backend/v1/settings" && call.method === "PUT") return putAnswer();
    return problem(404, "The requested resource was not found");
  }) as unknown as typeof fetch;
  render(<SessionProvider><SettingsProvider><GeneralSettingsPage /></SettingsProvider></SessionProvider>);
}

const settingsCalls = () => calls.filter((call) => call.url === "/api/backend/v1/settings");
const lastPutBody = () => JSON.parse(calls.filter((call) => call.method === "PUT").at(-1)?.body ?? "null");

describe("GeneralSettingsPage", () => {
  beforeEach(() => {
    calls = [];
    user = adminUser();
    getAnswers = [() => json(remoteSettings)];
    putAnswer = () => problem(500, "unexpected PUT");
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("does not fetch without SETTINGS.read", async () => {
    user = makeUser();
    renderPage();
    await waitFor(() => expect(calls.some((call) => call.url === "/api/backend/v1/users/me")).toBe(true));
    // Let the /users/me response settle so the page renders with the loaded user.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(await screen.findByText("No tienes permiso para consultar la configuración general.")).toBeInTheDocument();
    expect(settingsCalls()).toHaveLength(0);
  });

  it("renders remote values for a reader", async () => {
    user = makeUser({ permissions: [permission(ENTITY_IDS.SETTINGS, { read: true })] });
    getAnswers = [() => json({ ...remoteSettings, signupEnabled: true })];
    renderPage();
    expect(await screen.findByDisplayValue("Acme Console")).toBeInTheDocument();
    expect(screen.getByText("Versión 3. Un conflicto 409 recarga el formulario.")).toBeInTheDocument();
    const signup = screen.getByRole("checkbox", { name: SIGNUP_LABEL });
    expect(signup).toBeChecked();
    expect(signup).toBeDisabled();
    expect(screen.getByText(RESEND_NOTE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Guardar" })).not.toBeInTheDocument();
  });

  it("loads public signup off from the server", async () => {
    renderPage();
    expect(await screen.findByRole("checkbox", { name: SIGNUP_LABEL })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });

  it("toggling public signup marks the form dirty and is sent in the PUT", async () => {
    const actor = userEvent.setup();
    putAnswer = () => json({ ...remoteSettings, signupEnabled: true, version: 4 });
    renderPage();
    const signup = await screen.findByRole("checkbox", { name: SIGNUP_LABEL });
    await actor.click(signup);
    expect(signup).toBeChecked();
    const saveButton = screen.getByRole("button", { name: "Guardar" });
    expect(saveButton).toBeEnabled();
    await actor.click(saveButton);
    expect(await screen.findByText("La configuración se actualizó.")).toBeInTheDocument();
    expect(lastPutBody()).toEqual({
      version: 3,
      displayName: "Acme Console",
      logoUrl: "",
      defaultLocale: "en",
      signupEnabled: true,
    });
    expect(screen.getByRole("checkbox", { name: SIGNUP_LABEL })).toBeChecked();
    expect(screen.getByText("Versión 4. Un conflicto 409 recarga el formulario.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });

  it("omits signupEnabled when only the name changes", async () => {
    const actor = userEvent.setup();
    putAnswer = () => json({ ...remoteSettings, displayName: "Nueva", version: 4 });
    renderPage();
    const name = await screen.findByDisplayValue("Acme Console");
    await actor.clear(name);
    await actor.type(name, "Nueva");
    await actor.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("La configuración se actualizó.")).toBeInTheDocument();
    expect(lastPutBody()).toEqual({ version: 3, displayName: "Nueva", logoUrl: "", defaultLocale: "en" });
    expect(lastPutBody()).not.toHaveProperty("signupEnabled");
  });

  it("omits signupEnabled when the checkbox is toggled back to the loaded value", async () => {
    const actor = userEvent.setup();
    putAnswer = () => json({ ...remoteSettings, displayName: "Nueva", version: 4 });
    renderPage();
    const signup = await screen.findByRole("checkbox", { name: SIGNUP_LABEL });
    await actor.click(signup);
    await actor.click(signup);
    expect(signup).not.toBeChecked();
    const name = screen.getByDisplayValue("Acme Console");
    await actor.clear(name);
    await actor.type(name, "Nueva");
    await actor.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("La configuración se actualizó.")).toBeInTheDocument();
    expect(lastPutBody()).not.toHaveProperty("signupEnabled");
    expect(lastPutBody()).toMatchObject({ displayName: "Nueva" });
  });

  it("shows field errors on 422, including signupEnabled", async () => {
    const actor = userEvent.setup();
    putAnswer = () => problem(422, "Request contains invalid fields", {
      errors: [{ field: "jwtSecret", code: "protected" }, { field: "signupEnabled", code: "unknown" }],
    });
    renderPage();
    await actor.click(await screen.findByRole("checkbox", { name: SIGNUP_LABEL }));
    await actor.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("jwtSecret: Esta clave no es configurable desde la consola.")).toBeInTheDocument();
    expect(screen.getByText("signupEnabled: Esta clave no forma parte del esquema.")).toBeInTheDocument();
  });

  it("reloads after a 409 conflict", async () => {
    const actor = userEvent.setup();
    getAnswers = [
      () => json(remoteSettings),
      () => json({ ...remoteSettings, displayName: "Otro", version: 9, signupEnabled: true }),
    ];
    putAnswer = () => problem(409, "The settings were updated by someone else");
    renderPage();
    const name = await screen.findByDisplayValue("Acme Console");
    await actor.type(name, " X");
    await actor.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Alguien actualizó la configuración. Recargamos la versión actual.")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("Otro")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: SIGNUP_LABEL })).toBeChecked();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });

  it("offers retry when the backend is down", async () => {
    getAnswers = [() => problem(503, "Backend no disponible")];
    renderPage();
    expect(await screen.findByText("No pudimos cargar la configuración.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});
