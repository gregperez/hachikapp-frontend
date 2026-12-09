import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedConsultation, SharedHistoryEntry, SharedVaccine } from "@/lib/types";
import { PatientHistory } from "./patient-history";
import { HISTORY_EMPTY } from "./pet-history";

const PET = "5b0b7a4e-3c1d-4f5e-8a9b-1c2d3e4f5a6b";
const base = `/api/backend/v1/shared/pets/${PET}`;

function consultation(over: Partial<SharedConsultation> = {}): SharedConsultation {
  return {
    id: "c-own", kind: "control", occurredOn: "2026-12-01", attachmentCount: 0, attachments: [], version: 2,
    doctorName: "Dra. Vera Soto", place: "Clínica Sur", recordedByLabel: "Dra. Vera Soto, Clínica Sur", signedByMe: true, ...over,
  };
}

function dose(over: Partial<SharedVaccine> = {}): SharedVaccine {
  return {
    id: "v1", name: "Antirrábica", appliedOn: "2026-11-20", periodKind: "yearly", nextDueOn: "2027-11-20", nextDueManual: false,
    hasPhoto: false, hasCertificate: false, locked: true, recordedByLabel: "Dra. Vera Soto, Clínica Sur", signedByMe: true,
    status: "up_to_date", version: 1, ...over,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let entries: SharedHistoryEntry[];

function stub() {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url, method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    if (call.method === "GET") return json({ data: entries, limit: 20, hasNext: false });
    if (call.method === "DELETE") return new Response(null, { status: 204 });
    const body = typeof call.body === "string" ? JSON.parse(call.body) : {};
    return json(consultation({ id: "c-new", ...body }), 201);
  }));
}

const entry = (c: SharedConsultation): SharedHistoryEntry => ({ source: "consultation", id: c.id, occurredOn: c.occurredOn, consultation: c });

describe("PatientHistory", () => {
  beforeEach(() => { calls = []; entries = []; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("reads the shared history and shows the empty text", async () => {
    stub();
    render(<PatientHistory petId={PET} />);
    expect(await screen.findByText(HISTORY_EMPTY)).toBeInTheDocument();
    expect(document.getElementById("historial")).not.toBeNull();
    expect(calls[0].url).toBe(`${base}/history`);
  });

  it("offers Editar and Eliminar only on the consultations this vet signed", async () => {
    entries = [
      entry(consultation({ id: "c-own", kind: "illness" })),
      entry(consultation({ id: "c-other", kind: "dental", recordedByLabel: "Dr. Otro, Clínica Norte", signedByMe: false })),
      entry(consultation({ id: "c-owner", kind: "grooming", recordedByLabel: undefined, doctorName: undefined, place: undefined, signedByMe: false })),
      { source: "vaccine", id: "v1", occurredOn: "2026-11-20", dose: dose() },
    ];
    stub();
    render(<PatientHistory petId={PET} />);
    const own = (await screen.findByText("Enfermedad")).closest("li") as HTMLElement;
    expect(within(own).getByText("Registrada por Dra. Vera Soto, Clínica Sur")).toBeInTheDocument();
    expect(within(own).getByRole("button", { name: /^Editar consulta/ })).toBeInTheDocument();
    expect(within(own).getByRole("button", { name: /^Eliminar consulta/ })).toBeInTheDocument();
    const other = screen.getByText("Dental").closest("li") as HTMLElement;
    expect(within(other).getByText("Registrada por Dr. Otro, Clínica Norte")).toBeInTheDocument();
    expect(within(other).queryByRole("button", { name: /Editar|Eliminar/ })).toBeNull();
    const owners = screen.getByText("Peluquería").closest("li") as HTMLElement;
    expect(within(owners).queryByRole("button", { name: /Editar|Eliminar/ })).toBeNull();
    const vaccine = screen.getByText("Antirrábica").closest("li") as HTMLElement;
    expect(within(vaccine).getByRole("link", { name: "Ver en Vacunas" })).toHaveAttribute("href", "#vacunas");
  });

  it("downloads attachments through the shared route", async () => {
    entries = [entry(consultation({
      id: "c-other", signedByMe: false, attachmentCount: 1,
      attachments: [{ id: "a1", filename: "ficha.jpg", contentType: "image/jpeg", createdAt: "" }],
    }))];
    stub();
    render(<PatientHistory petId={PET} />);
    await userEvent.click(await screen.findByRole("button", { name: "Ver detalle" }));
    expect(screen.getByRole("link", { name: "ficha.jpg" })).toHaveAttribute("href", `${base}/consultations/c-other/attachments/a1`);
  });

  it("Registrar consulta opens the signed form and saves through the vet route", async () => {
    stub();
    render(<PatientHistory petId={PET} />);
    await userEvent.click(await screen.findByRole("button", { name: /Registrar consulta/ }));
    expect(screen.queryByLabelText("Doctor")).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText("Tipo"), "control");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === `${base}/consultations`)).toBe(true));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull());
  });

  it("deletes its own consultation through the vet route", async () => {
    entries = [entry(consultation({ id: "c-own" }))];
    stub();
    render(<PatientHistory petId={PET} />);
    await userEvent.click(await screen.findByRole("button", { name: /^Eliminar consulta/ }));
    const confirm = screen.getByRole("group", { name: /Confirmar eliminación/ });
    await userEvent.click(within(confirm).getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === `${base}/consultations/c-own`)).toBe(true));
  });
});
