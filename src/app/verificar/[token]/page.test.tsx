import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "Vx7k-2QpLm_9RtYuIoPaSdFgHjKlZxCvBnM0123456";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/verificar/Vx7k-2QpLm_9RtYuIoPaSdFgHjKlZxCvBnM0123456",
    params: { token: "Vx7k-2QpLm_9RtYuIoPaSdFgHjKlZxCvBnM0123456" },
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

import VerifyEmailPage from "./page";

const LINK_INVALID = "Enlace inválido o vencido";

function problem(status: number, detail: string) {
  return new Response(JSON.stringify({ title: detail, detail, status }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: string };
let calls: Call[];
let verifyAnswer: () => Response | Promise<Response>;

const realFetch = globalThis.fetch;

const LEVELS = ["log", "info", "warn", "error", "debug"] as const;

/** Runs the steps with console output captured (and restored afterwards), returning what was logged. */
async function captureConsole(steps: () => Promise<void>): Promise<string> {
  const saved = LEVELS.map((level) => [level, console[level]] as const);
  const logged: unknown[][] = [];
  for (const level of LEVELS) console[level] = (...args: unknown[]) => { logged.push(args); };
  try {
    await steps();
  } finally {
    for (const [level, original] of saved) console[level] = original;
  }
  return JSON.stringify(logged);
}

function renderPage(strict = false) {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body as string | undefined };
    calls.push(call);
    if (call.url === "/api/backend/v1/auth/verify-email" && call.method === "POST") return verifyAnswer();
    return problem(401, "Unauthorized");
  }) as unknown as typeof fetch;
  // Rendered on its own: no SessionProvider, as the public route has none.
  render(strict ? <StrictMode><VerifyEmailPage /></StrictMode> : <VerifyEmailPage />);
}

const verifyCalls = () => calls.filter((call) => call.url === "/api/backend/v1/auth/verify-email");

describe("VerifyEmailPage", () => {
  beforeEach(() => {
    calls = [];
    verifyAnswer = () => new Response(null, { status: 204 });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("posts the token from the route once on load and links to the login", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Cuenta activada" })).toBeInTheDocument();
    expect(verifyCalls()).toHaveLength(1);
    expect(verifyCalls()[0].method).toBe("POST");
    expect(JSON.parse(verifyCalls()[0].body ?? "")).toEqual({ token: TOKEN });
    expect(screen.getByRole("link", { name: /Iniciar sesión/ })).toHaveAttribute("href", "/login");
  });

  it("posts only once even when the effect runs twice (StrictMode)", async () => {
    renderPage(true);
    expect(await screen.findByRole("heading", { name: "Cuenta activada" })).toBeInTheDocument();
    expect(verifyCalls()).toHaveLength(1);
  });

  it("shows a waiting state while the link is checked", async () => {
    let release: (response: Response) => void = () => {};
    verifyAnswer = () => new Promise<Response>((resolve) => { release = resolve; });
    renderPage();
    expect(await screen.findByText("Activando tu cuenta…")).toBeInTheDocument();
    release(new Response(null, { status: 204 }));
    expect(await screen.findByRole("heading", { name: "Cuenta activada" })).toBeInTheDocument();
  });

  it("shows the invalid link message with a way to ask for another on 404", async () => {
    verifyAnswer = () => problem(404, "The link is not valid or has expired");
    renderPage();
    expect(await screen.findByRole("heading", { name: LINK_INVALID })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Pedir otro/ })).toHaveAttribute("href", "/login");
    expect(screen.queryByText("Cuenta activada")).not.toBeInTheDocument();
    expect(screen.queryByText(/not valid/)).not.toBeInTheDocument();
  });

  it("treats a malformed link (422) like an invalid one", async () => {
    verifyAnswer = () => problem(422, "Validation failed");
    renderPage();
    expect(await screen.findByRole("heading", { name: LINK_INVALID })).toBeInTheDocument();
  });

  it("asks to wait when rate limited (429) without blaming the link", async () => {
    verifyAnswer = () => problem(429, "Too many requests, try again later");
    renderPage();
    expect(await screen.findByText("Hiciste muchos intentos. Espera un momento e intenta de nuevo.")).toBeInTheDocument();
    expect(screen.queryByText(LINK_INVALID)).not.toBeInTheDocument();
    expect(screen.queryByText("Cuenta activada")).not.toBeInTheDocument();
  });

  it("never renders or logs the token", async () => {
    const logged = await captureConsole(async () => {
      renderPage();
      expect(document.body.innerHTML).not.toContain(TOKEN);
      await screen.findByRole("heading", { name: "Cuenta activada" });
    });
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(logged).not.toContain(TOKEN);
  });

  it("never renders or logs the token when the link fails", async () => {
    verifyAnswer = () => problem(404, "The link is not valid or has expired");
    const logged = await captureConsole(async () => {
      renderPage();
      await screen.findByRole("heading", { name: LINK_INVALID });
    });
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(logged).not.toContain(TOKEN);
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
    expect(covered("/dashboard/pacientes")).toBe(true);
  });

  it.each([
    "/registro",
    `/verificar/${TOKEN}`,
    "/olvide-contrasena",
    `/restablecer/${TOKEN}`,
  ])("leaves %s public, so a visitor is not sent to the login", (pathname) => {
    expect(covered(pathname)).toBe(false);
  });
});
