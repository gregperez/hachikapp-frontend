import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/registro",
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

import SignupPage from "./page";

const GOOD = "Paseos-Largos-por-el-Parque-2026";
const CHECK_EMAIL = "Revisa tu correo";
const UNAVAILABLE = "El registro no está disponible por ahora";
const RATE_LIMITED = "Hiciste muchos intentos. Espera un momento e intenta de nuevo.";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string, code?: string, errors?: Array<{ field: string; code: string }>) {
  return new Response(JSON.stringify({ title: detail, detail, status, code, errors }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: string };
let calls: Call[];
let configAnswer: () => Response;
let signupAnswer: () => Response;

const realFetch = globalThis.fetch;

async function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body as string | undefined };
    calls.push(call);
    if (call.url === "/api/backend/v1/public/config" && call.method === "GET") return configAnswer();
    if (call.url === "/api/backend/v1/auth/signup" && call.method === "POST") return signupAnswer();
    return problem(401, "Unauthorized");
  }) as unknown as typeof fetch;
  // Rendered on its own: no SessionProvider, as the public route has none.
  render(<SignupPage />);
  await waitFor(() => expect(calls.some((call) => call.url === "/api/backend/v1/public/config")).toBe(true));
}

const signupCalls = () => calls.filter((call) => call.url === "/api/backend/v1/auth/signup");

async function fillOwner(overrides: { name?: string; email?: string; password?: string } = {}) {
  const { name = "Ana Pérez", email = "ana@example.test", password = GOOD } = overrides;
  if (name) await userEvent.type(await screen.findByLabelText("Nombre"), name);
  if (email) await userEvent.type(screen.getByLabelText("Correo electrónico"), email);
  if (password) await userEvent.type(screen.getByLabelText("Contraseña"), password);
}

const submit = () => userEvent.click(screen.getByRole("button", { name: "Crear cuenta" }));

describe("SignupPage", () => {
  beforeEach(() => {
    calls = [];
    configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: true } });
    signupAnswer = () => json(202, { status: 202, message: "Si el correo es válido, te enviamos instrucciones.", data: null });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("shows the form with the password guide and the three account types", async () => {
    await renderPage();
    expect(await screen.findByLabelText("Nombre")).toHaveAttribute("required");
    expect(screen.getByLabelText("Correo electrónico")).toHaveAttribute("required");
    expect(screen.getByLabelText("Contraseña")).toHaveAttribute("required");
    expect(screen.getByText("La contraseña debe cumplir lo siguiente:")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Dueño" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Veterinario" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Paseador" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Nombre profesional")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Clínica")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Iniciar sesión/ })).toHaveAttribute("href", "/login");
  });

  it("shows the professional fields only for a vet, and requires them", async () => {
    await renderPage();
    await userEvent.click(await screen.findByRole("radio", { name: "Veterinario" }));
    expect(screen.getByLabelText("Nombre profesional")).toHaveAttribute("required");
    expect(screen.getByLabelText("Clínica")).toHaveAttribute("required");
    await userEvent.click(screen.getByRole("radio", { name: "Paseador" }));
    expect(screen.queryByLabelText("Nombre profesional")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Clínica")).not.toBeInTheDocument();
  });

  it("posts the exact owner body and then asks to check the email", async () => {
    await renderPage();
    await fillOwner();
    await submit();
    expect(await screen.findByRole("heading", { name: CHECK_EMAIL })).toBeInTheDocument();
    expect(signupCalls()).toHaveLength(1);
    expect(JSON.parse(signupCalls()[0].body as string)).toEqual({
      name: "Ana Pérez",
      email: "ana@example.test",
      password: GOOD,
      accountType: "owner",
    });
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
  });

  it("posts the exact vet body with the professional data", async () => {
    await renderPage();
    await fillOwner({ name: "Vera Ruiz", email: "vera@example.test" });
    await userEvent.click(screen.getByRole("radio", { name: "Veterinario" }));
    await userEvent.type(screen.getByLabelText("Nombre profesional"), "Dra. Vera Ruiz");
    await userEvent.type(screen.getByLabelText("Clínica"), "Clínica Sur");
    await submit();
    await screen.findByRole("heading", { name: CHECK_EMAIL });
    expect(JSON.parse(signupCalls()[0].body as string)).toEqual({
      name: "Vera Ruiz",
      email: "vera@example.test",
      password: GOOD,
      accountType: "vet",
      professionalName: "Dra. Vera Ruiz",
      clinic: "Clínica Sur",
    });
  });

  it("posts a walker account", async () => {
    await renderPage();
    await fillOwner({ name: "Leo Gómez", email: "leo@example.test" });
    await userEvent.click(screen.getByRole("radio", { name: "Paseador" }));
    await submit();
    await screen.findByRole("heading", { name: CHECK_EMAIL });
    expect(JSON.parse(signupCalls()[0].body as string).accountType).toBe("walker");
  });

  it.each([
    ["200", () => json(200, { status: 200, message: "Ok", data: null })],
    ["202", () => json(202, { status: 202, message: "Si el correo es válido, te enviamos instrucciones.", data: null })],
    ["204", () => new Response(null, { status: 204 })],
  ])("shows the same check-your-email message on %s", async (_label, answer) => {
    signupAnswer = answer;
    await renderPage();
    await fillOwner();
    await submit();
    expect(await screen.findByRole("heading", { name: CHECK_EMAIL })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("ana@example.test");
  });

  it("does not send without the required fields", async () => {
    await renderPage();
    await screen.findByLabelText("Nombre");
    await submit();
    expect(await screen.findByText("Escribe tu nombre")).toBeInTheDocument();
    expect(screen.getByText("Escribe tu correo electrónico")).toBeInTheDocument();
    expect(signupCalls()).toHaveLength(0);
  });

  it("does not send a vet without professional name and clinic", async () => {
    await renderPage();
    await fillOwner();
    await userEvent.click(screen.getByRole("radio", { name: "Veterinario" }));
    await submit();
    expect(await screen.findByText("Escribe tu nombre profesional")).toBeInTheDocument();
    expect(screen.getByText("Escribe el nombre de la clínica")).toBeInTheDocument();
    expect(signupCalls()).toHaveLength(0);
  });

  it("rejects a password outside the policy before sending it", async () => {
    await renderPage();
    await fillOwner({ password: "corta" });
    await submit();
    expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
    expect(signupCalls()).toHaveLength(0);
  });

  it("shows and applies the minimum length from the public config", async () => {
    configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: true, passwordMinLength: 20 } });
    await renderPage();
    expect(await screen.findByText("Entre 20 y 128 caracteres")).toBeInTheDocument();
    // 19 characters: enough for the default of 8, short for the live 20.
    await fillOwner({ password: "Huellas-Felices-202" });
    await submit();
    expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
    expect(signupCalls()).toHaveLength(0);
  });

  it("accepts a password at the live minimum", async () => {
    configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: true, passwordMinLength: 10 } });
    await renderPage();
    expect(await screen.findByText("Entre 10 y 128 caracteres")).toBeInTheDocument();
    await fillOwner({ password: "Huellas-10" });
    await submit();
    expect(await screen.findByRole("heading", { name: CHECK_EMAIL })).toBeInTheDocument();
    expect(signupCalls()).toHaveLength(1);
  });

  // Missing (a backend that predates the setting) or malformed: the page falls back to 8.
  for (const [label, passwordMinLength] of [["missing", undefined], ["not a number", "12"], ["out of range", 7]] as const) {
    it(`falls back to 8 when the config's minimum is ${label}: rejects 7 characters`, async () => {
      configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: true, passwordMinLength } });
      await renderPage();
      expect(await screen.findByText("Entre 8 y 128 caracteres")).toBeInTheDocument();
      await fillOwner({ password: "Huella7" });
      await submit();
      expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
      expect(signupCalls()).toHaveLength(0);
    });

    it(`falls back to 8 when the config's minimum is ${label}: accepts 8 characters`, async () => {
      configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: true, passwordMinLength } });
      await renderPage();
      await fillOwner({ password: "Huellas8" });
      await submit();
      expect(await screen.findByRole("heading", { name: CHECK_EMAIL })).toBeInTheDocument();
      expect(JSON.parse(signupCalls()[0].body ?? "")).toMatchObject({ password: "Huellas8" });
    });
  }

  it("rejects a password containing the name before sending it", async () => {
    await renderPage();
    await fillOwner({ name: "Ana Pérez", password: "mi-perro-quiere-a-Pérez-2026" });
    await submit();
    expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
    expect(signupCalls()).toHaveLength(0);
  });

  it("marks the fields the server rejects (422)", async () => {
    signupAnswer = () => problem(422, "Request contains invalid fields", "VALIDATION_ERROR", [
      { field: "Email", code: "email" },
      { field: "Name", code: "max" },
    ]);
    await renderPage();
    await fillOwner();
    await submit();
    expect(await screen.findByText("Revisa los datos marcados en el formulario.")).toBeInTheDocument();
    expect(screen.getByText("Revisa el correo electrónico")).toBeInTheDocument();
    expect(screen.getByText("Es demasiado largo")).toBeInTheDocument();
    expect(screen.getByLabelText("Correo electrónico")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("heading", { name: CHECK_EMAIL })).not.toBeInTheDocument();
  });

  it("explains a password the server rejects (422)", async () => {
    signupAnswer = () => problem(422, "Password does not meet the current policy", "VALIDATION_ERROR");
    await renderPage();
    await fillOwner();
    await submit();
    expect(await screen.findByText("La contraseña no cumple la política vigente. Revisa los requisitos indicados.")).toBeInTheDocument();
    expect(screen.getByLabelText("Contraseña")).toBeInTheDocument();
  });

  it("marks the password field when the server rejects the password (422)", async () => {
    signupAnswer = () => problem(422, "Password does not meet the current policy", "VALIDATION_ERROR");
    await renderPage();
    await fillOwner();
    await submit();
    const message = await screen.findByText("La contraseña no cumple la política vigente. Revisa los requisitos indicados.");
    const input = screen.getByLabelText("Contraseña");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(message.id).not.toBe("");
    expect(input.getAttribute("aria-describedby")).toBe(message.id);
  });

  it("shows the server's account type error under the account types (422)", async () => {
    signupAnswer = () => problem(422, "Request contains invalid fields", "VALIDATION_ERROR", [{ field: "AccountType", code: "oneof" }]);
    await renderPage();
    await fillOwner();
    await submit();
    const message = await screen.findByText("Elige un tipo de cuenta");
    expect(screen.getByRole("group", { name: "Tipo de cuenta" }).getAttribute("aria-describedby")).toBe(message.id);
  });

  it("announces form errors", async () => {
    signupAnswer = () => problem(429, "Too many requests, try again later", "TOO_MANY_REQUESTS");
    await renderPage();
    await fillOwner();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(RATE_LIMITED);
  });

  it("explains invalid professional data (422)", async () => {
    signupAnswer = () => problem(422, "The account type or professional data is not valid", "VALIDATION_ERROR");
    await renderPage();
    await fillOwner();
    await submit();
    expect(await screen.findByText("Revisa el tipo de cuenta y los datos profesionales.")).toBeInTheDocument();
  });

  it("asks to wait when rate limited (429)", async () => {
    signupAnswer = () => problem(429, "Too many requests, try again later", "TOO_MANY_REQUESTS");
    await renderPage();
    await fillOwner();
    await submit();
    expect(await screen.findByText(RATE_LIMITED)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: CHECK_EMAIL })).not.toBeInTheDocument();
  });

  it("says signup is unavailable when it is turned off", async () => {
    configAnswer = () => json(200, { status: 200, message: "Ok", data: { signupEnabled: false } });
    await renderPage();
    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByLabelText("Nombre")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Iniciar sesión/ })).toHaveAttribute("href", "/login");
  });

  it("says signup is unavailable when the config cannot be read", async () => {
    configAnswer = () => problem(500, "Internal");
    await renderPage();
    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
  });

  it("says signup is unavailable when it was turned off meanwhile (404)", async () => {
    signupAnswer = () => problem(404, "The requested resource was not found", "NOT_FOUND");
    await renderPage();
    await fillOwner();
    await submit();
    expect(await screen.findByText(UNAVAILABLE)).toBeInTheDocument();
  });

  it("sends only once while the request is in flight", async () => {
    let release: (response: Response) => void = () => {};
    signupAnswer = () => new Promise<Response>((resolve) => { release = resolve; }) as unknown as Response;
    await renderPage();
    await fillOwner();
    await submit();
    await userEvent.click(screen.getByRole("button", { name: /Crear cuenta|Creando/ }));
    expect(signupCalls()).toHaveLength(1);
    release(json(202, { status: 202, message: "Ok", data: null }));
    await screen.findByRole("heading", { name: CHECK_EMAIL });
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
  const source = readFileSync(path.join(process.cwd(), "src/middleware.ts"), "utf8");
  const literal = /matcher:\s*(\[[^\]]*\])/.exec(source)?.[1] ?? "[]";
  const matchers = JSON.parse(literal.replace(/,\s*\]$/, "]")) as string[];
  const covered = (pathname: string) => matchers.some((matcher) => matcherToRegExp(matcher).test(pathname));

  it("leaves /registro public, so a visitor is not sent to the login", () => {
    expect(covered("/dashboard")).toBe(true);
    expect(covered("/registro")).toBe(false);
  });
});
