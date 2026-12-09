import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/session-provider";
import type { SharedPetSummary, User } from "@/lib/types";

const nav = vi.hoisted(() => {
  const state = { pathname: "/dashboard/pacientes", params: {}, search: new URLSearchParams(), router: { push: () => {}, replace: () => {}, refresh: () => {}, back: () => {} } };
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

import PatientsPage from "./page";

const ACK = "Si el chip existe, avisamos a sus dueños. Te llegará un aviso cuando respondan.";
const UNVERIFIED = "Tu cuenta de veterinario no está verificada. Un administrador debe verificarla.";

const vet: User = {
  id: "u1", name: "Dra. Vera Soto", email: "vera@example.com", active: true, isAdmin: false, roles: [], permissions: [],
  accountType: "vet", verified: true,
};

const patients: SharedPetSummary[] = [
  { id: "p1", kind: "vet", name: "Luna", species: "dog", photoUrl: "/v1/shared/pets/p1/photo?v=1", chipNumber: "900123456789012" },
  { id: "p2", kind: "vet", name: "Michi", species: "cat" },
];

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string) {
  return new Response(JSON.stringify({ title: detail, detail, status }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let user: User;
let list: SharedPetSummary[];
let chipAnswer: () => Response | Promise<Response>;

const realFetch = globalThis.fetch;

function stub() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    if (call.url.endsWith("/v1/users/me")) return json(user);
    if (call.url.endsWith("/v1/shared/pets")) return json(list);
    if (call.url.endsWith("/v1/access/requests/by-chip")) return chipAnswer();
    return problem(404, "The requested resource was not found");
  }) as unknown as typeof fetch;
}

function renderPage() {
  stub();
  render(<SessionProvider><PatientsPage /></SessionProvider>);
}

const chipCalls = () => calls.filter((call) => call.url.endsWith("/v1/access/requests/by-chip"));

async function requestChip(value: string) {
  const input = await screen.findByLabelText("Número de microchip");
  await userEvent.type(input, value);
  await userEvent.click(screen.getByRole("button", { name: "Solicitar acceso" }));
}

describe("PatientsPage", () => {
  beforeEach(() => {
    calls = [];
    user = vet;
    list = patients;
    // The backend acknowledgement is shorter than the page text: the page must show its own text every time.
    chipAnswer = () => json({ message: "Si el chip existe, avisamos a sus dueños." }, 202);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("lists the vet's patients with photo, species and chip, linking to each file", async () => {
    renderPage();
    const luna = await screen.findByRole("link", { name: /Luna/ });
    expect(luna).toHaveAttribute("href", "/dashboard/pacientes/p1");
    expect(screen.getByRole("img", { name: "Foto de Luna" })).toHaveAttribute("src", "/api/backend/v1/shared/pets/p1/photo?v=1");
    expect(screen.getByText(/900123456789012/)).toBeInTheDocument();
    const michi = screen.getByRole("link", { name: /Michi/ });
    expect(michi).toHaveAttribute("href", "/dashboard/pacientes/p2");
    expect(michi).toHaveTextContent("Gato");
    expect(michi).not.toHaveTextContent("Chip");
  });

  it("shows an empty state when there are no patients", async () => {
    list = [];
    renderPage();
    expect(await screen.findByText("Aún no tienes pacientes")).toBeInTheDocument();
  });

  it("shows the neutral acknowledgement after a chip request", async () => {
    renderPage();
    await requestChip("900 123-456.789012");
    expect(await screen.findByText(ACK)).toBeInTheDocument();
    expect(chipCalls()).toHaveLength(1);
    expect(JSON.parse(chipCalls()[0].body as string)).toEqual({ chip: "900123456789012" });
  });

  it.each([
    ["404", () => problem(404, "The requested resource was not found")],
    ["409", () => problem(409, "The resource already exists or conflicts with current state")],
  ])("shows the same message when the request answers %s", async (_label, answer) => {
    chipAnswer = answer;
    renderPage();
    await requestChip("900123456789012");
    expect(await screen.findByText(ACK)).toBeInTheDocument();
    expect(screen.queryByText(/No encontramos/)).not.toBeInTheDocument();
  });

  it.each([
    ["a network error", () => { throw new TypeError("Failed to fetch"); }, "Failed to fetch"],
    ["500", () => problem(500, "boom"), "boom"],
    ["401", () => problem(401, "Authentication required"), "Authentication required"],
    ["403", () => problem(403, "You do not have permission to perform this action"), "No tienes permiso para realizar esta acción."],
  ])("reports %s as an error instead of the acknowledgement", async (_label, answer, text) => {
    chipAnswer = answer as () => Response;
    renderPage();
    await requestChip("900123456789012");
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText(ACK)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Número de microchip")).toHaveValue("900123456789012");
  });

  it("shows the rate-limit message on 429", async () => {
    chipAnswer = () => problem(429, "Too many chip requests, try again later");
    renderPage();
    await requestChip("900123456789012");
    expect(await screen.findByText("Demasiados intentos, intenta más tarde")).toBeInTheDocument();
    expect(screen.queryByText(ACK)).not.toBeInTheDocument();
  });

  it("validates the chip format before sending", async () => {
    renderPage();
    await requestChip("12345");
    expect(await screen.findByText("El número de chip tiene entre 9 y 15 dígitos (normalmente 15).")).toBeInTheDocument();
    expect(chipCalls()).toHaveLength(0);
  });

  // A never-verified vet and a suspended one look the same (verified === false), so one neutral text serves both.
  it("tells an unverified vet that an administrator must verify the account", async () => {
    user = { ...vet, verified: false };
    list = [];
    renderPage();
    expect(await screen.findByText(UNVERIFIED)).toBeInTheDocument();
    expect(screen.queryByText(/suspendida/)).not.toBeInTheDocument();
  });

  it("does not show the verification notice to a verified vet", async () => {
    renderPage();
    await screen.findByRole("link", { name: /Luna/ });
    await waitFor(() => expect(calls.some((call) => call.url.endsWith("/v1/users/me"))).toBe(true));
    expect(screen.queryByText(UNVERIFIED)).not.toBeInTheDocument();
  });
});
