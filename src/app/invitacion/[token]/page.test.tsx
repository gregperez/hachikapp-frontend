import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "q3Jx-8fZk_2LmNpQrStUvWxYz0123456789abcdEFGH";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/invitacion/q3Jx-8fZk_2LmNpQrStUvWxYz0123456789abcdEFGH",
    params: { token: "q3Jx-8fZk_2LmNpQrStUvWxYz0123456789abcdEFGH" },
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

import InvitationPage from "./page";

const GOOD = "Paseos-Largos-por-el-Parque-2026";
const LINK_GONE = "Este enlace ya fue usado o venció. Pide una nueva invitación al dueño de la mascota.";

function problem(status: number, detail: string, code?: string) {
  return new Response(JSON.stringify({ title: detail, detail, status, code }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let acceptAnswer: () => Response;
let configAnswer: () => Response;

function config(passwordMinLength: number) {
  return new Response(JSON.stringify({ status: 200, message: "Ok", data: { signupEnabled: false, passwordMinLength } }), { status: 200, headers: { "Content-Type": "application/json" } });
}

const realFetch = globalThis.fetch;

function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    if (call.url === "/api/backend/v1/public/config" && call.method === "GET") return configAnswer();
    if (call.url === "/api/backend/v1/invitations/accept" && call.method === "POST") return acceptAnswer();
    return problem(401, "Unauthorized");
  }) as unknown as typeof fetch;
  // Rendered on its own: no SessionProvider, as the public route has none.
  render(<InvitationPage />);
}

const acceptCalls = () => calls.filter((call) => call.url === "/api/backend/v1/invitations/accept");

async function fill(password: string, confirmation = password) {
  if (password) await userEvent.type(screen.getByLabelText("Contraseña"), password);
  if (confirmation) await userEvent.type(screen.getByLabelText("Confirmar contraseña"), confirmation);
  await userEvent.click(screen.getByRole("button", { name: "Activar mi cuenta" }));
}

describe("InvitationPage", () => {
  beforeEach(() => {
    calls = [];
    acceptAnswer = () => new Response(null, { status: 204 });
    configAnswer = () => config(8);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("works without a session: it asks for nothing but the public config and the acceptance", async () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Crea tu contraseña" })).toBeInTheDocument();
    await fill(GOOD);
    await screen.findByText("Cuenta activada");
    expect(calls.map((call) => call.url)).toEqual(["/api/backend/v1/public/config", "/api/backend/v1/invitations/accept"]);
  });

  it("shows and applies the minimum length from the public config", async () => {
    configAnswer = () => config(20);
    renderPage();
    expect(await screen.findByText("Entre 20 y 128 caracteres")).toBeInTheDocument();
    // 19 characters: enough for the default of 8, short for the live 20.
    await fill("Huellas-Felices-202");
    expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
    expect(acceptCalls()).toHaveLength(0);
  });

  it("sends the token from the route with the password and links to the login", async () => {
    renderPage();
    await fill(GOOD);
    expect(await screen.findByText("Cuenta activada")).toBeInTheDocument();
    expect(JSON.parse(acceptCalls()[0].body as string)).toEqual({ token: TOKEN, password: GOOD });
    expect(screen.getByRole("link", { name: /Iniciar sesión/ })).toHaveAttribute("href", "/login");
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
  });

  it("never shows the token", async () => {
    renderPage();
    expect(document.body.textContent).not.toContain(TOKEN);
    await fill(GOOD);
    await screen.findByText("Cuenta activada");
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it("shows the password policy while typing", async () => {
    renderPage();
    expect(screen.getByText("La contraseña debe cumplir lo siguiente:")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Contraseña"), "corta");
    expect(screen.getByText("(5)")).toBeInTheDocument();
  });

  it("rejects a password outside the policy before sending it", async () => {
    renderPage();
    await fill("corta");
    expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
    expect(acceptCalls()).toHaveLength(0);
  });

  it("rejects a confirmation that does not match", async () => {
    renderPage();
    await fill(GOOD, `${GOOD}x`);
    expect(await screen.findByText("La confirmación no coincide con la contraseña.")).toBeInTheDocument();
    expect(acceptCalls()).toHaveLength(0);
  });

  it.each([
    ["404", () => problem(404, "The invitation link is not valid or has expired")],
    ["400", () => problem(400, "Request body is invalid")],
    ["410", () => problem(410, "Gone")],
  ])("shows the same used-or-expired message on %s", async (_label, answer) => {
    acceptAnswer = answer;
    renderPage();
    await fill(GOOD);
    expect(await screen.findByText(LINK_GONE)).toBeInTheDocument();
    expect(screen.queryByText("Cuenta activada")).not.toBeInTheDocument();
    expect(screen.queryByText(/not valid/)).not.toBeInTheDocument();
  });

  it("explains a password the server rejects (422) without blaming the link", async () => {
    acceptAnswer = () => problem(422, "Password does not meet the current policy", "VALIDATION_ERROR");
    renderPage();
    await fill(GOOD);
    expect(await screen.findByText("La contraseña no cumple la política vigente. Revisa los requisitos indicados.")).toBeInTheDocument();
    expect(screen.queryByText(LINK_GONE)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Contraseña")).toBeInTheDocument();
  });

  it("asks to wait when rate limited (429)", async () => {
    acceptAnswer = () => problem(429, "Too many requests");
    renderPage();
    await fill(GOOD);
    expect(await screen.findByText("Hiciste muchos intentos. Espera un momento e intenta de nuevo.")).toBeInTheDocument();
    expect(screen.queryByText(LINK_GONE)).not.toBeInTheDocument();
  });

  it("sends only once while the request is in flight", async () => {
    let release: (response: Response) => void = () => {};
    acceptAnswer = () => new Promise<Response>((resolve) => { release = resolve; }) as unknown as Response;
    renderPage();
    await fill(GOOD);
    await userEvent.click(screen.getByRole("button", { name: /Activar mi cuenta|Activando/ }));
    expect(acceptCalls()).toHaveLength(1);
    release(new Response(null, { status: 204 }));
    await waitFor(() => expect(screen.getByText("Cuenta activada")).toBeInTheDocument());
  });
});

/** Turns a Next.js middleware matcher ("/dashboard/:path*", "/t/:code/activar") into a RegExp. */
function matcherToRegExp(matcher: string): RegExp {
  const pattern = matcher
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":") && segment.endsWith("*")) return "(?:/.*)?";
      if (segment.startsWith(":")) return "/[^/]+";
      return segment ? `/${segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` : "";
    })
    .join("");
  return new RegExp(`^${pattern}/?$`);
}

describe("middleware matcher", () => {
  // Read from the source: next/server cannot be loaded outside Next, and the matcher is what decides.
  const source = readFileSync(path.join(process.cwd(), "src/middleware.ts"), "utf8");
  const literal = /matcher:\s*(\[[^\]]*\])/.exec(source)?.[1] ?? "[]";
  const matchers = JSON.parse(literal.replace(/,\s*\]$/, "]")) as string[];
  const covered = (pathname: string) => matchers.some((matcher) => matcherToRegExp(matcher).test(pathname));

  it("still protects the dashboard (sanity check of the parser)", () => {
    expect(matchers.length).toBeGreaterThan(0);
    expect(covered("/dashboard/paseos")).toBe(true);
    expect(covered("/t/K7M2Q9XR40/activar")).toBe(true);
  });

  it("leaves /invitacion/:token public, so the walker is not sent to the login", () => {
    expect(covered(`/invitacion/${TOKEN}`)).toBe(false);
    expect(covered("/invitacion")).toBe(false);
  });
});
