import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Consultation, HistoryEntry, Vaccine } from "@/lib/types";
import { HISTORY_EMPTY, PetHistory } from "./pet-history";

const PET = "2f1c5a0e-6a43-4f8e-9a51-0c2f3f9b7d11";
const base = `/api/backend/v1/pets/${PET}`;

function consultation(over: Partial<Consultation> = {}): Consultation {
  return {
    id: "c1", petId: PET, kind: "control", occurredOn: "2026-12-01", attachmentCount: 0, attachments: [],
    locked: false, deletable: true, version: 1, createdAt: "", updatedAt: "", ...over,
  };
}

function dose(over: Partial<Vaccine> = {}): Vaccine {
  return {
    id: "v1", petId: PET, name: "Antirrábica", appliedOn: "2026-11-20", periodKind: "yearly", nextDueOn: "2027-11-20",
    nextDueManual: false, hasPhoto: false, hasCertificate: false, status: "up_to_date", locked: false, version: 1,
    createdAt: "", updatedAt: "", ...over,
  };
}

function entryOf(c: Consultation): HistoryEntry {
  return { source: "consultation", id: c.id, occurredOn: c.occurredOn, occurredTime: c.occurredTime, consultation: c };
}

function doseEntry(source: "vaccine" | "deworming", d: Vaccine): HistoryEntry {
  return { source, id: d.id, occurredOn: d.appliedOn, dose: d };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string, code?: string) {
  return new Response(JSON.stringify({ title: detail, detail, status, code }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let pages: Record<string, { data: HistoryEntry[]; hasNext: boolean; nextCursor?: string }>;

function stub(handler?: (call: Call) => Response | undefined) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url, method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    const special = handler?.(call);
    if (special) return special;
    if (call.method === "GET" && call.url.startsWith(`${base}/history`)) {
      const cursor = new URL(call.url, "http://x").searchParams.get("cursor") ?? "";
      return json({ limit: 20, ...(pages[cursor] ?? { data: [], hasNext: false }) });
    }
    if (call.method === "DELETE") return new Response(null, { status: 204 });
    const body = typeof call.body === "string" ? JSON.parse(call.body) : {};
    return json(consultation({ id: "c-new", ...body }), 201);
  }));
}

function only(data: HistoryEntry[]) {
  pages = { "": { data, hasNext: false } };
}

describe("PetHistory", () => {
  beforeEach(() => { calls = []; pages = {}; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows the empty text in the #historial section", async () => {
    stub();
    render(<PetHistory petId={PET} />);
    expect(await screen.findByText(HISTORY_EMPTY)).toBeInTheDocument();
    expect(HISTORY_EMPTY).toBe("Aún no hay consultas registradas. Agrega la primera o sube los papeles antiguos.");
    const section = document.getElementById("historial") as HTMLElement;
    expect(within(section).getByRole("heading", { name: "Historial médico" })).toBeInTheDocument();
    expect(calls[0].url).toBe(`${base}/history`);
  });

  it("mixes the three sources in the order the server gives, linking doses to their sections", async () => {
    only([
      entryOf(consultation({ id: "c1", kind: "illness", occurredOn: "2026-12-01", occurredTime: "10:30", doctorName: "Dra. Pérez", place: "Clínica Sur", diagnosis: "Otitis externa" })),
      doseEntry("vaccine", dose({ id: "v1", name: "Antirrábica", appliedOn: "2026-11-20", vetName: "Dr. Soto" })),
      doseEntry("deworming", dose({ id: "d1", name: "Collar antipulgas y garrapatas", appliedOn: "2026-10-05", status: "superseded" })),
    ]);
    stub();
    render(<PetHistory petId={PET} />);
    const items = await screen.findAllByRole("listitem");
    const entries = items.filter((item) => item.classList.contains("history-entry"));
    expect(entries).toHaveLength(3);
    expect(within(entries[0]).getByText("Enfermedad")).toBeInTheDocument();
    expect(within(entries[0]).getByText(/10:30/)).toBeInTheDocument();
    expect(within(entries[0]).getByText("Dra. Pérez · Clínica Sur")).toBeInTheDocument();
    expect(within(entries[0]).getByText("Otitis externa")).toBeInTheDocument();
    expect(within(entries[1]).getByText("Antirrábica")).toBeInTheDocument();
    expect(within(entries[1]).getByText("Vacuna")).toBeInTheDocument();
    expect(within(entries[1]).getByRole("link", { name: "Ver en Vacunas" })).toHaveAttribute("href", "#vacunas");
    expect(within(entries[1]).queryByRole("button", { name: /Editar|Eliminar/ })).toBeNull();
    expect(within(entries[2]).getByText("Collar antipulgas y garrapatas")).toBeInTheDocument();
    expect(within(entries[2]).getByText("Desparasitante")).toBeInTheDocument();
    expect(within(entries[2]).getByRole("link", { name: "Ver en Desparasitantes" })).toHaveAttribute("href", "#desparasitantes");
    expect(within(entries[2]).queryByRole("button", { name: /Editar|Eliminar/ })).toBeNull();
  });

  it("loads the next page with Ver más and appends it", async () => {
    pages = {
      "": { data: [entryOf(consultation({ id: "c1", kind: "control" }))], hasNext: true, nextCursor: "cur/2" },
      "cur/2": { data: [entryOf(consultation({ id: "c2", kind: "dental", occurredOn: "2026-01-01" }))], hasNext: false },
    };
    stub();
    render(<PetHistory petId={PET} />);
    expect(await screen.findByText("Control")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ver más" }));
    expect(await screen.findByText("Dental")).toBeInTheDocument();
    expect(screen.getByText("Control")).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toEqual([`${base}/history`, `${base}/history?cursor=cur%2F2`]);
    expect(screen.queryByRole("button", { name: "Ver más" })).toBeNull();
  });

  it("keeps the loaded entries and shows the error when Ver más fails", async () => {
    pages = { "": { data: [entryOf(consultation({ id: "c1" }))], hasNext: true, nextCursor: "bad" } };
    stub((call) => call.url.includes("cursor=bad") ? problem(422, "History query contains invalid fields") : undefined);
    render(<PetHistory petId={PET} />);
    await userEvent.click(await screen.findByRole("button", { name: "Ver más" }));
    expect(await screen.findByText("No pudimos cargar más entradas del historial. Recarga la página.")).toBeInTheDocument();
    expect(screen.getByText("Control")).toBeInTheDocument();
  });

  it("does not repeat an entry that comes again on the next page", async () => {
    pages = {
      "": { data: [entryOf(consultation({ id: "c1", kind: "control" }))], hasNext: true, nextCursor: "p2" },
      p2: { data: [entryOf(consultation({ id: "c1", kind: "control" })), entryOf(consultation({ id: "c2", kind: "dental" }))], hasNext: false },
    };
    stub();
    render(<PetHistory petId={PET} />);
    await userEvent.click(await screen.findByRole("button", { name: "Ver más" }));
    expect(await screen.findByText("Dental")).toBeInTheDocument();
    expect(screen.getAllByText("Control")).toHaveLength(1);
    expect(document.querySelectorAll("li.history-entry")).toHaveLength(2);
  });

  it("drops a Ver más page that arrives after the history was reloaded", async () => {
    pages = { "": { data: [entryOf(consultation({ id: "c1", kind: "control" }))], hasNext: true, nextCursor: "late" } };
    let release: (response: Response) => void = () => {};
    const late = new Promise<Response>((resolve) => { release = resolve; });
    stub((call) => call.url.includes("cursor=late") ? (late as unknown as Response) : undefined);
    render(<PetHistory petId={PET} />);
    await userEvent.click(await screen.findByRole("button", { name: "Ver más" }));
    // While that page is in flight, a delete reloads the history from the first page.
    await userEvent.click(screen.getByRole("button", { name: /^Eliminar consulta/ }));
    only([entryOf(consultation({ id: "c3", kind: "surgery" }))]);
    await userEvent.click(within(screen.getByRole("group", { name: /Confirmar eliminación/ })).getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText("Cirugía")).toBeInTheDocument();
    await act(async () => {
      release(json({ data: [entryOf(consultation({ id: "c2", kind: "dental" }))], limit: 20, hasNext: true, nextCursor: "stale" }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByText("Dental")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ver más" })).toBeNull();
  });

  it("unfolds the full detail with the attachments", async () => {
    only([entryOf(consultation({
      id: "c1", weightKg: 12.5, temperatureC: 38.6, observations: "Decaído desde ayer", diagnosis: "Otitis", medicalOrder: "Gotas cada 12 horas",
      attachmentCount: 2,
      attachments: [
        { id: "a1", filename: "ficha.jpg", contentType: "image/jpeg", createdAt: "" },
        { id: "a2", filename: "examen.pdf", contentType: "application/pdf", createdAt: "" },
      ],
    }))]);
    stub();
    render(<PetHistory petId={PET} />);
    expect(await screen.findByText("2 adjuntos")).toBeInTheDocument();
    expect(screen.queryByText("12,5 kg")).toBeNull();
    expect(screen.getByText("Otitis")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Ver detalle" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Ocultar detalle" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("12,5 kg")).toBeInTheDocument();
    // The summary line is hidden while the detail is open, so the diagnosis is shown once.
    expect(screen.getAllByText("Otitis")).toHaveLength(1);
    expect(screen.getByText("38,6 °C")).toBeInTheDocument();
    expect(screen.getByText("Decaído desde ayer")).toBeInTheDocument();
    expect(screen.getByText("Gotas cada 12 horas")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ficha.jpg" })).toHaveAttribute("href", `${base}/consultations/c1/attachments/a1`);
    expect(screen.getByRole("link", { name: "examen.pdf" })).toHaveAttribute("href", `${base}/consultations/c1/attachments/a2`);
  });

  it("opens the form with Registrar consulta and reloads from the first page after saving", async () => {
    stub();
    render(<PetHistory petId={PET} preparePhoto={async () => new Blob(["x"], { type: "image/jpeg" })} />);
    await screen.findByText(HISTORY_EMPTY);
    await userEvent.click(screen.getByRole("button", { name: /Registrar consulta/ }));
    expect(screen.getByText("Si no quieres llenar todo, sube fotos de la ficha o los exámenes.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Tipo"), "exams");
    only([entryOf(consultation({ id: "c-new", kind: "exams" }))]);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Exámenes")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull();
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(2);
  });

  it("reopens the saved consultation with the reason when an attachment failed", async () => {
    stub((call) => call.url.endsWith("/attachments") ? problem(422, "The file must be a JPEG, PNG or PDF") : undefined);
    render(<PetHistory petId={PET} />);
    await screen.findByText(HISTORY_EMPTY);
    await userEvent.click(screen.getByRole("button", { name: /Registrar consulta/ }));
    await userEvent.selectOptions(screen.getByLabelText("Tipo"), "control");
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [new File(["%PDF-1"], "raro.pdf", { type: "application/pdf" })]);
    only([entryOf(consultation({ id: "c-new" }))]);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText(/no pudimos subir raro\.pdf \(El archivo debe ser JPEG, PNG o PDF\.\)/)).toBeInTheDocument();
    // The form is back in edit mode on the saved consultation, so a retry updates instead of duplicating.
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT" && c.url === `${base}/consultations/c-new`)).toBe(true));
  });

  it("edits and deletes the owner's own consultations, with inline confirmation", async () => {
    only([entryOf(consultation({ id: "c1", kind: "control", occurredOn: "2026-12-01" }))]);
    stub();
    render(<PetHistory petId={PET} />);
    await screen.findByText("Control");
    await userEvent.click(screen.getByRole("button", { name: /^Editar consulta/ }));
    expect(screen.getByLabelText("Tipo")).toHaveValue("control");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    await userEvent.click(screen.getByRole("button", { name: /^Eliminar consulta/ }));
    const confirm = screen.getByRole("group", { name: /Confirmar eliminación/ });
    expect(within(confirm).getByText("¿Eliminar esta consulta y sus adjuntos? No se puede deshacer.")).toBeInTheDocument();
    only([]);
    await userEvent.click(within(confirm).getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText(HISTORY_EMPTY)).toBeInTheDocument();
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe(`${base}/consultations/c1`);
  });

  it("shows a vet-signed consultation read-only with its signature", async () => {
    only([entryOf(consultation({ id: "c1", recordedByLabel: "Dra. Vera Soto, Clínica Sur", locked: true, deletable: false }))]);
    stub();
    render(<PetHistory petId={PET} />);
    expect(await screen.findByText("Registrada por Dra. Vera Soto, Clínica Sur")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Editar consulta/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Eliminar consulta/ })).toBeNull();
  });

  it("offers only Eliminar on a signed consultation whose vet lost the access", async () => {
    only([entryOf(consultation({ id: "c1", recordedByLabel: "Dra. Vera Soto, Clínica Sur", locked: false, deletable: true }))]);
    stub();
    render(<PetHistory petId={PET} />);
    expect(await screen.findByText("Registrada por Dra. Vera Soto, Clínica Sur")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Editar consulta/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Eliminar consulta/ })).toBeInTheDocument();
  });

  it("explains a locked conflict inside the confirmation", async () => {
    only([entryOf(consultation({ id: "c1" }))]);
    stub((call) => call.method === "DELETE" ? problem(409, "The consultation was signed by a vet and cannot be changed", "CONSULTATION_LOCKED") : undefined);
    render(<PetHistory petId={PET} />);
    await screen.findByText("Control");
    await userEvent.click(screen.getByRole("button", { name: /^Eliminar consulta/ }));
    const confirm = screen.getByRole("group", { name: /Confirmar eliminación/ });
    await userEvent.click(within(confirm).getByRole("button", { name: "Eliminar" }));
    expect(await within(confirm).findByText("Esta consulta fue registrada por un veterinario y no se puede modificar.")).toBeInTheDocument();
  });

  it("shows a load error with Reintentar", async () => {
    let fail = true;
    stub((call) => (fail && call.method === "GET" ? problem(500, "Algo falló") : undefined));
    render(<PetHistory petId={PET} />);
    expect(await screen.findByText("Algo falló")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(HISTORY_EMPTY)).toBeInTheDocument();
  });

  it("scrolls to the section when the url hash is #historial", async () => {
    const scroll = vi.fn();
    const original = window.HTMLElement.prototype.scrollIntoView;
    window.HTMLElement.prototype.scrollIntoView = scroll;
    window.location.hash = "#historial";
    try {
      stub();
      render(<PetHistory petId={PET} />);
      await screen.findByText(HISTORY_EMPTY);
      await waitFor(() => expect(scroll).toHaveBeenCalled());
    } finally {
      window.location.hash = "";
      window.HTMLElement.prototype.scrollIntoView = original;
    }
  });
});
