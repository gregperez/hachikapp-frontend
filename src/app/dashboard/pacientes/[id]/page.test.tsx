import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedPet, SharedVaccine } from "@/lib/types";

const PET_ID = "5b0b7a4e-3c1d-4f5e-8a9b-1c2d3e4f5a6b";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/dashboard/pacientes/5b0b7a4e-3c1d-4f5e-8a9b-1c2d3e4f5a6b",
    params: { id: "5b0b7a4e-3c1d-4f5e-8a9b-1c2d3e4f5a6b" },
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

import PatientPage from "./page";

const pet: SharedPet = {
  id: PET_ID, kind: "vet", name: "Luna", species: "dog", photoUrl: `/v1/shared/pets/${PET_ID}/photo?v=1`,
  breed: "Mestizo", color: "Café", sex: "female", size: "medium", distinctiveFeatures: "Mancha blanca en el pecho",
  birthDate: "2021-03-14", chipNumber: "900123456789012", weightKg: 12.5,
  health: { allergies: ["Pollo"], specialConditions: ["Epilepsia"], temperament: "Tranquila", surgeries: ["Esterilización"] },
  owner: { fullName: "Ana Pérez" },
};

function dose(over: Partial<SharedVaccine> = {}): SharedVaccine {
  return {
    id: "v-own", name: "Antirrábica", appliedOn: "2026-03-14", periodKind: "yearly", nextDueOn: "2099-03-14", nextDueManual: false,
    vetName: "Dra. Vera Soto", place: "Clínica Sur", hasPhoto: false, hasCertificate: false, locked: true,
    recordedByLabel: "Dra. Vera Soto, Clínica Sur", signedByMe: true, status: "up_to_date", version: 2, ...over,
  };
}

const vaccines: SharedVaccine[] = [
  dose(),
  dose({ id: "v-other", name: "Óctuple", recordedByLabel: "Dr. Otro, Clínica Norte", vetName: "Dr. Otro", place: "Clínica Norte", signedByMe: false }),
  dose({ id: "v-owner", name: "KC (tos de las perreras)", locked: false, recordedByLabel: undefined, vetName: undefined, place: undefined, signedByMe: false, hasCertificate: true }),
];

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string) {
  return new Response(JSON.stringify({ title: detail, detail, status }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let petAnswer: () => Response;
let list: SharedVaccine[];

const realFetch = globalThis.fetch;
const base = `/api/backend/v1/shared/pets/${PET_ID}`;

function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    if (call.url === base) return petAnswer();
    if (call.url === `${base}/vaccines` && call.method === "GET") return json(list);
    if (call.url === `${base}/vaccines` && call.method === "POST") return json(dose({ id: "v-new", ...JSON.parse(call.body as string) }), 201);
    if (call.method === "DELETE") return new Response(null, { status: 204 });
    return problem(404, "The requested resource was not found");
  }) as unknown as typeof fetch;
  render(<PatientPage />);
}

describe("PatientPage", () => {
  beforeEach(() => {
    calls = [];
    list = vaccines;
    petAnswer = () => json(pet);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("shows the shared file: photo, identity, health, owner name and chip", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Luna", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Foto de Luna" })).toHaveAttribute("src", `/api/backend/v1/shared/pets/${PET_ID}/photo?v=1`);
    for (const text of ["Mestizo", "Café", "Hembra", "Mediano", "Mancha blanca en el pecho", "Pollo", "Epilepsia", "Esterilización", "Tranquila", "Ana Pérez"]) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText(/900123456789012/).length).toBeGreaterThan(0);
    expect(screen.getByText(/12,5 kg/)).toBeInTheDocument();
  });

  it("never renders an address or phones, even if the payload carried them", async () => {
    petAnswer = () => json({
      ...pet,
      owner: { fullName: "Ana Pérez", phone: "+56 9 1234 5678", phoneAlt: "+56 9 8765 4321", address: "Av. Siempre Viva 742", comuna: "Ñuñoa" },
      secondOwner: { fullName: "Pedro Pérez", phone: "+56 9 5555 0000" },
    });
    renderPage();
    await screen.findByRole("heading", { name: "Luna", level: 2 });
    const text = document.body.textContent ?? "";
    for (const hidden of ["+56", "1234 5678", "Av. Siempre Viva", "Ñuñoa", "Pedro Pérez", "Dirección", "Teléfono", "Comuna"]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("renders only the fields that are present, without placeholders", async () => {
    petAnswer = () => json({ id: PET_ID, kind: "vet", name: "Luna", species: "dog" });
    list = [];
    renderPage();
    await screen.findByRole("heading", { name: "Luna", level: 2 });
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("Sin registrar");
    expect(text).not.toContain("Raza");
    expect(text).not.toContain("Dueño");
  });

  it("shows a no-access state on 404", async () => {
    petAnswer = () => problem(404, "The requested resource was not found");
    renderPage();
    expect(await screen.findByText("No tienes acceso a esta mascota")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Volver a mis pacientes/ })).toHaveAttribute("href", "/dashboard/pacientes");
  });

  it("lists every dose with its signature and lets the vet change only the doses it signed", async () => {
    renderPage();
    const mine = (await screen.findByText("Antirrábica")).closest("li") as HTMLElement;
    expect(within(mine).getByText("Registrada por Dra. Vera Soto, Clínica Sur (verificada)")).toBeInTheDocument();
    expect(within(mine).getByText("Al día")).toBeInTheDocument();
    expect(within(mine).getByRole("button", { name: "Editar Antirrábica" })).toBeInTheDocument();
    expect(within(mine).getByRole("button", { name: "Eliminar Antirrábica" })).toBeInTheDocument();

    const other = screen.getByText("Óctuple").closest("li") as HTMLElement;
    expect(within(other).getByText("Registrada por Dr. Otro, Clínica Norte (verificada)")).toBeInTheDocument();
    expect(within(other).queryByRole("button")).not.toBeInTheDocument();

    const owners = screen.getByText("KC (tos de las perreras)").closest("li") as HTMLElement;
    expect(within(owners).queryByText(/Registrada por/)).not.toBeInTheDocument();
    expect(within(owners).queryByRole("button")).not.toBeInTheDocument();
    expect(within(owners).getByRole("link", { name: "Ver certificado" })).toHaveAttribute("href", `${base}/vaccines/v-owner/certificate`);
  });

  it("Registrar vacuna opens the signed form and saves through the vet route", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /Registrar vacuna/ }));
    expect(screen.queryByLabelText("Veterinario")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Lugar")).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Séxtuple");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.some((call) => call.method === "POST" && call.url === `${base}/vaccines`)).toBe(true));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Guardar" })).not.toBeInTheDocument());
    expect(calls.filter((call) => call.url === `${base}/vaccines` && call.method === "GET").length).toBeGreaterThan(1);
  });

  it("deletes a dose it signed after confirming", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Eliminar Antirrábica" }));
    const confirm = screen.getByRole("group", { name: "Confirmar eliminación de Antirrábica" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(calls.some((call) => call.method === "DELETE" && call.url === `${base}/vaccines/v-own`)).toBe(true));
  });
});
