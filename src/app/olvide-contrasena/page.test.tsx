import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/olvide-contrasena",
    params: {},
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

import ForgotPasswordPage from "./page";

const EMAIL = "ana@example.test";
const NEUTRAL = "Si el correo tiene una cuenta, te enviamos un enlace para restablecer tu contraseña. El enlace vence en 1 hora; si no lo ves, revisa la carpeta de spam.";
const RATE_LIMITED = "Hiciste muchos intentos. Espera un momento e intenta de nuevo.";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string, errors?: Array<{ field: string; code: string }>) {
  return new Response(JSON.stringify({ title: detail, detail, status, errors }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: string };
let calls: Call[];
let forgotAnswer: () => Response | Promise<Response>;

const realFetch = globalThis.fetch;
const ACCEPTED = () => json(202, { status: 202, message: "If the email can receive it, we sent a message", data: null });

function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body as string | undefined };
    calls.push(call);
    if (call.url === "/api/backend/v1/auth/forgot-password" && call.method === "POST") return forgotAnswer();
    return problem(401, "Unauthorized");
  }) as unknown as typeof fetch;
  // Rendered on its own: no SessionProvider, as the public route has none.
  render(<ForgotPasswordPage />);
}

const forgotCalls = () => calls.filter((call) => call.url === "/api/backend/v1/auth/forgot-password");

async function ask(email: string) {
  if (email) await userEvent.type(screen.getByLabelText("Correo electrónico"), email);
  await userEvent.click(screen.getByRole("button", { name: "Enviar enlace" }));
}

describe("ForgotPasswordPage", () => {
  beforeEach(() => {
    calls = [];
    forgotAnswer = ACCEPTED;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("works without a session and sends only the email", async () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Olvidé mi contraseña" })).toBeInTheDocument();
    await ask(EMAIL);
    await screen.findByText(NEUTRAL);
    expect(calls.map((call) => call.url)).toEqual(["/api/backend/v1/auth/forgot-password"]);
    expect(JSON.parse(forgotCalls()[0].body ?? "")).toEqual({ email: EMAIL });
  });

  it("shows the neutral message with a link back to the login", async () => {
    renderPage();
    await ask(`  ${EMAIL} `);
    expect(await screen.findByText(NEUTRAL)).toBeInTheDocument();
    expect(JSON.parse(forgotCalls()[0].body ?? "")).toEqual({ email: EMAIL });
    expect(screen.getByRole("link", { name: /Iniciar sesión/ })).toHaveAttribute("href", "/login");
    expect(screen.queryByLabelText("Correo electrónico")).not.toBeInTheDocument();
  });

  it("asks for the email before sending", async () => {
    renderPage();
    await ask("");
    expect(await screen.findByText("Escribe tu correo electrónico")).toBeInTheDocument();
    expect(forgotCalls()).toHaveLength(0);
  });

  it("asks to wait when rate limited (429) and keeps the form", async () => {
    forgotAnswer = () => problem(429, "Too many requests, try again later");
    renderPage();
    await ask(EMAIL);
    expect(await screen.findByRole("alert")).toHaveTextContent(RATE_LIMITED);
    expect(screen.queryByText(NEUTRAL)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Correo electrónico")).toHaveValue(EMAIL);
  });

  it("points at a malformed email (422) instead of claiming it was sent", async () => {
    forgotAnswer = () => problem(422, "Validation failed", [{ field: "Email", code: "email" }]);
    renderPage();
    await ask("ana@");
    expect(await screen.findByText("Revisa el correo electrónico")).toBeInTheDocument();
    expect(screen.queryByText(NEUTRAL)).not.toBeInTheDocument();
  });

  it("sends only once while the request is in flight", async () => {
    let release: (response: Response) => void = () => {};
    forgotAnswer = () => new Promise<Response>((resolve) => { release = resolve; });
    renderPage();
    await ask(EMAIL);
    await userEvent.click(screen.getByRole("button", { name: /Enviar enlace|Enviando/ }));
    expect(forgotCalls()).toHaveLength(1);
    release(ACCEPTED());
    expect(await screen.findByText(NEUTRAL)).toBeInTheDocument();
  });
});
