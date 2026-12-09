import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { User } from "@/lib/types";

import UsersPage from "./page";

function mk(id: string, name: string, extra: Partial<User> = {}): User {
  return { id, name, email: `${id}@example.com`, active: true, isAdmin: false, roles: [], permissions: [], ...extra };
}

const owner = mk("u1", "Olga Dueña");
const pendingVet = mk("u2", "Dr. Pendiente", { accountType: "vet", verified: false });
const verifiedVet = mk("u3", "Dra. Verificada", { accountType: "vet", verified: true });
const walker = mk("u4", "Pablo Paseador", { accountType: "walker" });
const all = [owner, pendingVet, verifiedVet, walker];

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let passwordMinLength: number;
const realFetch = globalThis.fetch;

function stub() {
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    const path = call.url.replace("/api/backend/", "");
    if (call.method === "GET" && path.startsWith("v1/users?")) return json({ data: all, hasNext: false, nextCursor: "" });
    const detail = path.match(/^v1\/users\/([^/?]+)$/);
    if (call.method === "GET" && detail) return json(all.find((u) => u.id === detail[1]));
    if (call.method === "GET" && path === "v1/public/config") return json({ signupEnabled: false, passwordMinLength });
    if (call.method === "GET" && path.startsWith("v1/roles")) return json({ data: [], hasNext: false, nextCursor: "" });
    return json({});
  }) as unknown as typeof fetch;
}

const writes = (method: string) => calls.filter((call) => call.method === method);

async function openCreate() {
  await screen.findByText("Dr. Pendiente");
  await userEvent.click(screen.getByRole("button", { name: /Nuevo usuario/ }));
  return screen.findByLabelText("Tipo de cuenta");
}

async function fillCommon() {
  await userEvent.type(screen.getByLabelText("Nombre completo"), "Vera Soto");
  await userEvent.type(screen.getByLabelText("Correo electrónico"), "vera@example.com");
  await userEvent.type(screen.getByLabelText(/Contraseña temporal/), "Una-clave-muy-larga-2026!");
}

describe("UsersPage", () => {
  beforeEach(() => {
    calls = [];
    passwordMinLength = 8;
    stub();
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("shows professional name and clinic only for the vet account type", async () => {
    render(<UsersPage />);
    const select = await openCreate();
    expect(screen.queryByLabelText("Nombre profesional")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Clínica")).not.toBeInTheDocument();
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["Dueño de mascota", "Veterinario"]);
    await userEvent.selectOptions(select, "vet");
    expect((screen.getByLabelText("Nombre profesional") as HTMLInputElement).required).toBe(true);
    expect((screen.getByLabelText("Clínica") as HTMLInputElement).required).toBe(true);
    await userEvent.selectOptions(select, "owner");
    expect(screen.queryByLabelText("Nombre profesional")).not.toBeInTheDocument();
  });

  it("creates an owner with exactly name, email and password", async () => {
    render(<UsersPage />);
    await openCreate();
    await fillCommon();
    await userEvent.click(screen.getByRole("button", { name: "Crear usuario" }));
    await waitFor(() => expect(writes("POST")).toHaveLength(1));
    expect(writes("POST")[0].url).toBe("/api/backend/v1/users");
    expect(JSON.parse(writes("POST")[0].body as string)).toEqual({ name: "Vera Soto", email: "vera@example.com", password: "Una-clave-muy-larga-2026!" });
  });

  it("asks for the minimum length from the public config", async () => {
    passwordMinLength = 30;
    render(<UsersPage />);
    await openCreate();
    expect(await screen.findByText("Entre 30 y 128 caracteres")).toBeInTheDocument();
    expect(screen.getByLabelText(/Contraseña temporal/)).toHaveAttribute("placeholder", "Mínimo 30 caracteres");
    // 25 characters: enough for the default of 8, short for the live 30.
    await fillCommon();
    await userEvent.click(screen.getByRole("button", { name: "Crear usuario" }));
    expect(await screen.findByText("La contraseña no cumple los requisitos indicados.")).toBeInTheDocument();
    expect(writes("POST")).toHaveLength(0);
  });

  it("creates a vet with account type, professional name and clinic", async () => {
    render(<UsersPage />);
    const select = await openCreate();
    await userEvent.selectOptions(select, "vet");
    await fillCommon();
    await userEvent.type(screen.getByLabelText("Nombre profesional"), "Dra. Vera Soto");
    await userEvent.type(screen.getByLabelText("Clínica"), "Clínica Huellas");
    await userEvent.click(screen.getByRole("button", { name: "Crear usuario" }));
    await waitFor(() => expect(writes("POST")).toHaveLength(1));
    expect(JSON.parse(writes("POST")[0].body as string)).toEqual({
      name: "Vera Soto", email: "vera@example.com", password: "Una-clave-muy-larga-2026!",
      accountType: "vet", professionalName: "Dra. Vera Soto", clinic: "Clínica Huellas",
    });
  });

  it("verifies an unverified vet through PUT v1/users/{id}/verification", async () => {
    render(<UsersPage />);
    await userEvent.click(await screen.findByTitle("Verificar veterinario"));
    await waitFor(() => expect(writes("PUT")).toHaveLength(1));
    expect(writes("PUT")[0].url).toBe("/api/backend/v1/users/u2/verification");
    expect(JSON.parse(writes("PUT")[0].body as string)).toEqual({ verified: true });
    expect(await screen.findByText("Veterinario verificado.")).toBeInTheDocument();
  });

  it("suspends a verified vet", async () => {
    render(<UsersPage />);
    await userEvent.click(await screen.findByTitle("Suspender veterinario"));
    await waitFor(() => expect(writes("PUT")).toHaveLength(1));
    expect(writes("PUT")[0].url).toBe("/api/backend/v1/users/u3/verification");
    expect(JSON.parse(writes("PUT")[0].body as string)).toEqual({ verified: false });
    expect(await screen.findByText("Veterinario suspendido.")).toBeInTheDocument();
  });

  it("tags vets and walkers and offers the toggle only on vet rows", async () => {
    render(<UsersPage />);
    await screen.findByText("Olga Dueña");
    const row = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
    expect(within(row("Olga Dueña")).queryByTitle(/veterinario/)).not.toBeInTheDocument();
    expect(within(row("Olga Dueña")).queryByText("Veterinario")).not.toBeInTheDocument();
    expect(within(row("Pablo Paseador")).getByText("Paseador")).toBeInTheDocument();
    expect(within(row("Pablo Paseador")).queryByTitle(/veterinario/)).not.toBeInTheDocument();
    expect(within(row("Dr. Pendiente")).getByText("Veterinario")).toBeInTheDocument();
    expect(within(row("Dr. Pendiente")).getByText("Sin verificar")).toBeInTheDocument();
    expect(within(row("Dra. Verificada")).getByText("Verificado")).toBeInTheDocument();
    expect(screen.getAllByTitle(/veterinario$/)).toHaveLength(2);
  });
});
