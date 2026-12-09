import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureConsole } from "@/test/console";

const TOKEN = "Rz4n-8WqEr_TyUiOpAsDfGhJkLzXcVbNm9876543210";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/restablecer/Rz4n-8WqEr_TyUiOpAsDfGhJkLzXcVbNm9876543210",
    params: { token: "Rz4n-8WqEr_TyUiOpAsDfGhJkLzXcVbNm9876543210" },
    search: new URLSearchParams(),
    router: { push: () => {}, replace: () => {}, refresh: () => {}, back: () => {} },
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

import ResetPasswordPage from "./page";

const GOOD = "Paseos-Largos-por-el-Parque-2026";
const LINK_INVALID = "Enlace inválido o vencido";
const DONE = "Contraseña actualizada";

function problem(status: number, detail: string, code?: string, errors?: Array<{ field: string; code: string }>) {
  return new Response(JSON.stringify({ title: detail, detail, status, code, errors }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: string };
let calls: Call[];
let resetAnswer: () => Response | Promise<Response>;
let configAnswer: () => Response;

const realFetch = globalThis.fetch;

function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body as string | undefined };
    calls.push(call);
    if (call.url === "/api/backend/v1/public/config" && call.method === "GET") return configAnswer();
    if (call.url === "/api/backend/v1/auth/reset-password" && call.method === "POST") return resetAnswer();
    return problem(401, "Unauthorized");
  }) as unknown as typeof fetch;
  // Rendered on its own: no SessionProvider, as the public route has none.
  render(<ResetPasswordPage />);
}

function config(passwordMinLength: number) {
  return new Response(JSON.stringify({ status: 200, message: "Ok", data: { signupEnabled: false, passwordMinLength } }), { status: 200, headers: { "Content-Type": "application/json" } });
}

const resetCalls = () => calls.filter((call) => call.url === "/api/backend/v1/auth/reset-password");

async function fill(password: string, confirmation = password) {
  if (password) await userEvent.type(screen.getByLabelText("Nueva contraseña"), password);
  if (confirmation) await userEvent.type(screen.getByLabelText("Confirmar contraseña"), confirmation);
  await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
}

describe("ResetPasswordPage", () => {
  beforeEach(() => {
    calls = [];
    resetAnswer = () => new Response(null, { status: 204 });
    configAnswer = () => config(8);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("only reads the public config until the form is sent", async () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Elige una nueva contraseña" })).toBeInTheDocument();
    await waitFor(() => expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual(["GET /api/backend/v1/public/config"]));
  });

  it("shows and applies the minimum length from the public config", async () => {
    configAnswer = () => config(20);
    renderPage();
    expect(await screen.findByText("Entre 20 y 128 caracteres")).toBeInTheDocument();
    // 19 characters: enough for the default of 8, short for the live 20.
    await fill("Huellas-Felices-202");
    expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
    expect(resetCalls()).toHaveLength(0);
  });

  it("accepts a password at the live minimum", async () => {
    configAnswer = () => config(10);
    renderPage();
    expect(await screen.findByText("Entre 10 y 128 caracteres")).toBeInTheDocument();
    await fill("Huellas-10");
    expect(await screen.findByRole("heading", { name: DONE })).toBeInTheDocument();
    expect(resetCalls()).toHaveLength(1);
  });

  // Unreadable, missing (a backend that predates the setting) or malformed: the page falls back to 8.
  const fallbacks: Array<[string, () => Response]> = [
    ["cannot be read", () => problem(503, "Service unavailable")],
    ["has no minimum", () => new Response(JSON.stringify({ status: 200, message: "Ok", data: { signupEnabled: false } }), { status: 200 })],
    ["has a minimum that is not a number", () => new Response(JSON.stringify({ status: 200, message: "Ok", data: { passwordMinLength: "12" } }), { status: 200 })],
  ];
  for (const [label, answer] of fallbacks) {
    it(`falls back to 8 when the config ${label}: rejects 7 characters`, async () => {
      configAnswer = answer;
      renderPage();
      await waitFor(() => expect(calls.some((call) => call.url === "/api/backend/v1/public/config")).toBe(true));
      await fill("Huella7");
      expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
      expect(resetCalls()).toHaveLength(0);
    });

    it(`falls back to 8 when the config ${label}: accepts 8 characters`, async () => {
      configAnswer = answer;
      renderPage();
      await waitFor(() => expect(calls.some((call) => call.url === "/api/backend/v1/public/config")).toBe(true));
      expect(await screen.findByText("Entre 8 y 128 caracteres")).toBeInTheDocument();
      await fill("Huellas8");
      expect(await screen.findByRole("heading", { name: DONE })).toBeInTheDocument();
      expect(JSON.parse(resetCalls()[0].body ?? "")).toEqual({ token: TOKEN, password: "Huellas8" });
    });
  }

  it("sends the token from the route with the password and links to the login", async () => {
    renderPage();
    await fill(GOOD);
    expect(await screen.findByRole("heading", { name: DONE })).toBeInTheDocument();
    expect(resetCalls()).toHaveLength(1);
    expect(JSON.parse(resetCalls()[0].body ?? "")).toEqual({ token: TOKEN, password: GOOD });
    expect(screen.getByRole("link", { name: /Iniciar sesión/ })).toHaveAttribute("href", "/login");
    expect(screen.queryByLabelText("Nueva contraseña")).not.toBeInTheDocument();
  });

  it("shows the password policy while typing", async () => {
    renderPage();
    expect(screen.getByText("La contraseña debe cumplir lo siguiente:")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Nueva contraseña"), "corta");
    expect(screen.getByText("(5)")).toBeInTheDocument();
  });

  it("rejects a password outside the policy before sending it", async () => {
    renderPage();
    await fill("corta");
    expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
    expect(resetCalls()).toHaveLength(0);
  });

  it("rejects a confirmation that does not match", async () => {
    renderPage();
    await fill(GOOD, `${GOOD}x`);
    expect(await screen.findByText("La confirmación no coincide con la contraseña.")).toBeInTheDocument();
    expect(resetCalls()).toHaveLength(0);
  });

  it("marks the password field and announces a password outside the policy", async () => {
    renderPage();
    await fill("corta");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("La contraseña no cumple los requisitos indicados.");
    const password = screen.getByLabelText("Nueva contraseña");
    expect(password).toHaveAttribute("aria-invalid", "true");
    expect(password.getAttribute("aria-describedby")).toBe(alert.id);
    expect(screen.getByLabelText("Confirmar contraseña")).not.toHaveAttribute("aria-invalid");
  });

  it("marks the confirmation field when it does not match", async () => {
    renderPage();
    await fill(GOOD, `${GOOD}x`);
    const alert = await screen.findByRole("alert");
    const confirmation = screen.getByLabelText("Confirmar contraseña");
    expect(confirmation).toHaveAttribute("aria-invalid", "true");
    expect(confirmation.getAttribute("aria-describedby")).toBe(alert.id);
    expect(screen.getByLabelText("Nueva contraseña")).not.toHaveAttribute("aria-invalid");
  });

  it("clears the field marks once the password is accepted locally", async () => {
    resetAnswer = () => problem(429, "Too many requests, try again later");
    renderPage();
    await fill(GOOD, `${GOOD}x`);
    await screen.findByText("La confirmación no coincide con la contraseña.");
    await userEvent.clear(screen.getByLabelText("Confirmar contraseña"));
    await userEvent.type(screen.getByLabelText("Confirmar contraseña"), GOOD);
    await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Hiciste muchos intentos. Espera un momento e intenta de nuevo.");
    expect(screen.getByLabelText("Confirmar contraseña")).not.toHaveAttribute("aria-invalid");
    expect(screen.getByLabelText("Nueva contraseña")).not.toHaveAttribute("aria-invalid");
  });

  it("shows the invalid link message with a way to ask for another on 404", async () => {
    resetAnswer = () => problem(404, "The link is not valid or has expired");
    renderPage();
    await fill(GOOD);
    expect(await screen.findByRole("heading", { name: LINK_INVALID })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Pedir otro/ })).toHaveAttribute("href", "/olvide-contrasena");
    expect(screen.queryByText(DONE)).not.toBeInTheDocument();
    expect(screen.queryByText(/not valid/)).not.toBeInTheDocument();
  });

  it("explains a password the server rejects (422) and keeps the form, as the link still works", async () => {
    resetAnswer = () => problem(422, "Password does not meet the current policy", "VALIDATION_ERROR");
    renderPage();
    await fill(GOOD);
    expect(await screen.findByText("La contraseña no cumple la política vigente. Revisa los requisitos indicados.")).toBeInTheDocument();
    expect(screen.queryByText(LINK_INVALID)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nueva contraseña")).toHaveAttribute("aria-invalid", "true");
  });

  it("treats a malformed token (422 on the token field) like an invalid link", async () => {
    resetAnswer = () => problem(422, "Validation failed", "VALIDATION_ERROR", [{ field: "Token", code: "max" }]);
    renderPage();
    await fill(GOOD);
    expect(await screen.findByRole("heading", { name: LINK_INVALID })).toBeInTheDocument();
  });

  it("asks to wait when rate limited (429) without blaming the link", async () => {
    resetAnswer = () => problem(429, "Too many requests, try again later");
    renderPage();
    await fill(GOOD);
    expect(await screen.findByText("Hiciste muchos intentos. Espera un momento e intenta de nuevo.")).toBeInTheDocument();
    expect(screen.queryByText(LINK_INVALID)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nueva contraseña")).toBeInTheDocument();
  });

  it("sends only once while the request is in flight", async () => {
    let release: (response: Response) => void = () => {};
    resetAnswer = () => new Promise<Response>((resolve) => { release = resolve; });
    renderPage();
    await fill(GOOD);
    await userEvent.click(screen.getByRole("button", { name: /Cambiar contraseña|Guardando/ }));
    expect(resetCalls()).toHaveLength(1);
    release(new Response(null, { status: 204 }));
    expect(await screen.findByRole("heading", { name: DONE })).toBeInTheDocument();
  });

  it("never renders or logs the token", async () => {
    const logged = await captureConsole(async () => {
      renderPage();
      expect(document.body.innerHTML).not.toContain(TOKEN);
      await fill(GOOD);
      await screen.findByRole("heading", { name: DONE });
    });
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(logged).not.toContain(TOKEN);
  });

  it("never renders or logs the token when the link fails", async () => {
    resetAnswer = () => problem(404, "The link is not valid or has expired");
    const logged = await captureConsole(async () => {
      renderPage();
      await fill(GOOD);
      await screen.findByRole("heading", { name: LINK_INVALID });
    });
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(logged).not.toContain(TOKEN);
  });
});
