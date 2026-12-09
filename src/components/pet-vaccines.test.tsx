import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { doseCalendarUrl, doseFileUrl } from "@/lib/doses";
import { vaccineCalendarUrl, vaccineFileUrl } from "@/lib/vaccines";
import type { Vaccine } from "@/lib/types";
import { VACCINE_UPLOAD_FAILED_MESSAGE } from "./vaccine-form";
import { PetDewormings, PetVaccines } from "./pet-vaccines";

const PET = "2f1c5a0e-6a43-4f8e-9a51-0c2f3f9b7d11";

function vac(over: Partial<Vaccine> = {}): Vaccine {
  return {
    id: "v1", petId: PET, name: "Antirrábica", appliedOn: "2026-01-31", periodKind: "yearly", nextDueOn: "2099-01-31",
    nextDueManual: false, hasPhoto: false, hasCertificate: false, status: "up_to_date", locked: false, version: 1,
    createdAt: "2026-01-31T10:00:00Z", updatedAt: "2026-01-31T10:00:00Z", ...over,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let list: Vaccine[];

function stub(handler?: (call: Call) => Response | undefined) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url, method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    const special = handler?.(call);
    if (special) return special;
    if (call.method === "GET") return json(list);
    if (call.method === "DELETE") return new Response(null, { status: 204 });
    if (call.url.endsWith("/photo") || call.url.endsWith("/certificate")) return new Response(null, { status: 204 });
    return json(vac(JSON.parse(call.body as string)), 201);
  }));
}

const EMPTY = "Aún no registras vacunas. Agrega la primera para que te avisemos cuando toque la siguiente.";

describe("PetVaccines", () => {
  beforeEach(() => { calls = []; list = []; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows the empty text", async () => {
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(document.getElementById("vacunas")).not.toBeNull();
  });

  it("groups by vaccine showing the latest dose with its badge and a folded history", async () => {
    list = [
      vac({ id: "new", appliedOn: "2026-02-01", nextDueOn: "2099-02-01" }),
      vac({ id: "old", appliedOn: "2025-02-01", nextDueOn: "2026-02-01", status: "superseded", vetName: "Dra. Pérez" }),
      vac({ id: "u", name: "Triple felina", appliedOn: "2026-03-01", periodKind: "single", nextDueOn: undefined, status: "single" }),
    ];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    expect(await screen.findByText("Antirrábica")).toBeInTheDocument();
    expect(screen.getByText("Triple felina")).toBeInTheDocument();
    expect(screen.getByText("Al día")).toBeInTheDocument();
    expect(screen.getByText("Dosis única")).toBeInTheDocument();
    expect(screen.queryByText(/Dra\. Pérez/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Ver dosis anteriores (1)" }));
    expect(screen.getByText(/Dra\. Pérez/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ocultar dosis anteriores" }));
    expect(screen.queryByText(/Dra\. Pérez/)).toBeNull();
  });

  it("deletes with inline confirmation and can cancel", async () => {
    list = [vac()];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    await screen.findByText("Antirrábica");
    await userEvent.click(screen.getByRole("button", { name: "Eliminar Antirrábica" }));
    expect(screen.getByText("¿Eliminar este registro? No se puede deshacer.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText("¿Eliminar este registro? No se puede deshacer.")).toBeNull();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Eliminar Antirrábica" }));
    const group = screen.getByText("¿Eliminar este registro? No se puede deshacer.").parentElement as HTMLElement;
    list = [];
    await userEvent.click(within(group).getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe(`/api/backend/v1/pets/${PET}/vaccines/v1`);
  });

  it("offers the calendar link only with a next due date", async () => {
    list = [vac({ id: "a" }), vac({ id: "b", name: "Triple felina", periodKind: "single", nextDueOn: undefined, status: "single" })];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    await screen.findByText("Antirrábica");
    const links = screen.getAllByRole("link", { name: "Agregar al calendario" });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", vaccineCalendarUrl(PET, "a"));
    expect(links[0]).toHaveAttribute("download");
  });

  it("shows photo and certificate links only when they exist", async () => {
    list = [vac({ id: "a", hasPhoto: true }), vac({ id: "b", name: "Óctuple", hasCertificate: true })];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    await screen.findByText("Antirrábica");
    const photo = screen.getByRole("link", { name: "Ver foto" });
    expect(photo).toHaveAttribute("href", vaccineFileUrl(PET, "a", "photo"));
    expect(photo).toHaveAttribute("target", "_blank");
    expect(photo).toHaveAttribute("rel", "noopener");
    expect(screen.getAllByRole("link", { name: "Ver foto" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Ver certificado" })).toHaveAttribute("href", vaccineFileUrl(PET, "b", "certificate"));
    expect(screen.getAllByRole("link", { name: "Ver certificado" })).toHaveLength(1);
  });

  it("opens the form with Registrar vacuna and reloads after saving", async () => {
    stub();
    const preparePhoto = vi.fn(async () => new Blob(["jpg"], { type: "image/jpeg" }));
    render(<PetVaccines petId={PET} species="dog" preparePhoto={preparePhoto} />);
    await screen.findByText(EMPTY);
    await userEvent.click(screen.getByRole("button", { name: "Registrar vacuna" }));
    fireEvent.change(screen.getByLabelText("Vacuna"), { target: { value: "Antirrábica" } });
    list = [vac()];
    await userEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    expect(await screen.findByText("Al día")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Guardar/ })).toBeNull();
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(2);
  });

  it("keeps an upload-failed banner after saving", async () => {
    stub((c) => (c.url.endsWith("/photo") ? new Response(JSON.stringify({ detail: "x", status: 500 }), { status: 500, headers: { "Content-Type": "application/problem+json" } }) : undefined));
    const preparePhoto = vi.fn(async () => new Blob(["jpg"], { type: "image/jpeg" }));
    render(<PetVaccines petId={PET} species="dog" preparePhoto={preparePhoto} />);
    await screen.findByText(EMPTY);
    await userEvent.click(screen.getByRole("button", { name: "Registrar vacuna" }));
    fireEvent.change(screen.getByLabelText("Vacuna"), { target: { value: "Antirrábica" } });
    await userEvent.upload(screen.getByLabelText("Foto"), new File(["x"], "v.png", { type: "image/png" }));
    list = [vac()];
    await userEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    // The form reopens in edit mode, so its next-due <output> is also a status; find the banner by text.
    const banner = await screen.findByText(VACCINE_UPLOAD_FAILED_MESSAGE);
    expect(banner).toHaveAttribute("role", "status");
  });

  it("keeps the specific upload error in the banner after the form reopens in edit mode", async () => {
    stub((c) => (c.url.endsWith("/photo")
      ? new Response(JSON.stringify({ title: "Unprocessable", detail: "The file must be a PDF, JPEG or PNG", status: 422, errors: [{ field: "file", code: "format" }] }), { status: 422, headers: { "Content-Type": "application/problem+json" } })
      : undefined));
    const preparePhoto = vi.fn(async () => new Blob(["jpg"], { type: "image/jpeg" }));
    render(<PetVaccines petId={PET} species="dog" preparePhoto={preparePhoto} />);
    await screen.findByText(EMPTY);
    await userEvent.click(screen.getByRole("button", { name: "Registrar vacuna" }));
    fireEvent.change(screen.getByLabelText("Vacuna"), { target: { value: "Antirrábica" } });
    await userEvent.upload(screen.getByLabelText("Foto"), new File(["x"], "v.png", { type: "image/png" }));
    list = [vac()];
    await userEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    const banner = await screen.findByText("El archivo debe ser PDF, JPEG o PNG.");
    expect(banner).toHaveAttribute("role", "status");
    await waitFor(() => expect(calls.filter((c) => c.method === "GET")).toHaveLength(2));
    expect(screen.getByRole("button", { name: /Guardar/ })).toBeInTheDocument();
    expect(screen.queryByText(VACCINE_UPLOAD_FAILED_MESSAGE)).toBeNull();
  });

  it("reopens the saved dose in edit mode after a failed upload so it can be retried", async () => {
    let photoAttempts = 0;
    stub((c) => {
      if (!c.url.endsWith("/photo")) return undefined;
      photoAttempts += 1;
      if (photoAttempts > 1) return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ detail: "x", status: 500 }), { status: 500, headers: { "Content-Type": "application/problem+json" } });
    });
    const preparePhoto = vi.fn(async () => new Blob(["jpg"], { type: "image/jpeg" }));
    render(<PetVaccines petId={PET} species="dog" preparePhoto={preparePhoto} />);
    await screen.findByText(EMPTY);
    await userEvent.click(screen.getByRole("button", { name: "Registrar vacuna" }));
    fireEvent.change(screen.getByLabelText("Vacuna"), { target: { value: "Antirrábica" } });
    await userEvent.upload(screen.getByLabelText("Foto"), new File(["x"], "v.png", { type: "image/png" }));
    list = [vac({ version: 7 })];
    await userEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    expect(await screen.findByText(VACCINE_UPLOAD_FAILED_MESSAGE)).toHaveAttribute("role", "status");
    await waitFor(() => expect(calls.filter((c) => c.method === "GET")).toHaveLength(2));
    // The form stays open, now editing the saved dose.
    expect(screen.getByRole("button", { name: /Guardar/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Vacuna")).toHaveValue("Antirrábica");

    await userEvent.upload(screen.getByLabelText("Foto"), new File(["x"], "v.png", { type: "image/png" }));
    await userEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Guardar/ })).toBeNull());
    const writes = calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.url}`);
    expect(writes).toEqual([
      `POST /api/backend/v1/pets/${PET}/vaccines`,
      `PUT /api/backend/v1/pets/${PET}/vaccines/v1/photo`,
      `PUT /api/backend/v1/pets/${PET}/vaccines/v1`,
      `PUT /api/backend/v1/pets/${PET}/vaccines/v1/photo`,
    ]);
  });

  it("colours an overdue dose with the danger tone", async () => {
    list = [vac({ nextDueOn: "2020-01-01", status: "up_to_date" })];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    const badge = (await screen.findByText(/^Vencida hace/)).closest(".status-badge");
    expect(badge).toHaveClass("danger");
  });

  it("scrolls to the section when the url hash is #vacunas", async () => {
    const original = HTMLElement.prototype.scrollIntoView;
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const previous = window.location.hash;
    window.location.hash = "#vacunas";
    try {
      stub();
      render(<PetVaccines petId={PET} species="dog" />);
      await screen.findByText(EMPTY);
      await waitFor(() => expect(scroll).toHaveBeenCalled());
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
      window.location.hash = previous;
    }
  });

  it("reloads the list when deleting a dose that no longer exists", async () => {
    list = [vac()];
    stub((c) => (c.method === "DELETE" ? new Response(JSON.stringify({ detail: "Not found", status: 404 }), { status: 404, headers: { "Content-Type": "application/problem+json" } }) : undefined));
    render(<PetVaccines petId={PET} species="dog" />);
    await screen.findByText("Antirrábica");
    await userEvent.click(screen.getByRole("button", { name: "Eliminar Antirrábica" }));
    list = [];
    const group = screen.getByRole("group", { name: /Confirmar eliminación/ });
    await userEvent.click(within(group).getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  });

  it("shows the vet signature on a signed dose without edit or delete, keeping the file links", async () => {
    list = [
      vac({ id: "signed", name: "Óctuple", locked: true, recordedByLabel: "Dra. Vera Soto, Clínica Sur", hasCertificate: true }),
      vac({ id: "own" }),
    ];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    await screen.findByText("Óctuple");
    expect(screen.getByText("Registrada por Dra. Vera Soto, Clínica Sur (verificada)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar Óctuple" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Eliminar Óctuple" })).toBeNull();
    expect(screen.getByRole("link", { name: "Ver certificado" })).toHaveAttribute("href", vaccineFileUrl(PET, "signed", "certificate"));
    expect(screen.getByRole("button", { name: "Editar Antirrábica" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Eliminar Antirrábica" })).toBeInTheDocument();
    expect(screen.getAllByText(/Registrada por/)).toHaveLength(1);
  });

  it("does not print an empty signer name on a signed dose", async () => {
    list = [vac({ id: "signed", name: "Óctuple", locked: true, recordedByLabel: "" })];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    await screen.findByText("Óctuple");
    expect(screen.queryByText(/undefined/)).toBeNull();
    expect(screen.getByText("Registrada por un veterinario (verificada)")).toBeInTheDocument();
  });

  it("shows a signed dose in the history without actions", async () => {
    list = [
      vac({ id: "new", appliedOn: "2026-02-01" }),
      vac({ id: "old", appliedOn: "2025-02-01", status: "superseded", locked: true, recordedByLabel: "Dr. Gómez" }),
    ];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    await userEvent.click(await screen.findByRole("button", { name: "Ver dosis anteriores (1)" }));
    expect(screen.getByText("Registrada por Dr. Gómez (verificada)")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Editar / })).toHaveLength(1);
  });

  it("explains a vaccine-locked conflict when deleting", async () => {
    list = [vac()];
    stub((c) => (c.method === "DELETE" ? new Response(JSON.stringify({ detail: "The dose was signed by a vet and cannot be changed or deleted", code: "VACCINE_LOCKED", status: 409 }), { status: 409, headers: { "Content-Type": "application/problem+json" } }) : undefined));
    render(<PetVaccines petId={PET} species="dog" />);
    await screen.findByText("Antirrábica");
    await userEvent.click(screen.getByRole("button", { name: "Eliminar Antirrábica" }));
    const group = screen.getByRole("group", { name: /Confirmar eliminación/ });
    await userEvent.click(within(group).getByRole("button", { name: "Eliminar" }));
    expect(await within(group).findByText("Esta dosis fue registrada por un veterinario y no se puede modificar.")).toBeInTheDocument();
  });

  it("shows a delete error inside the confirmation", async () => {
    list = [vac()];
    stub((c) => (c.method === "DELETE" ? new Response(JSON.stringify({ detail: "boom", status: 500 }), { status: 500, headers: { "Content-Type": "application/problem+json" } }) : undefined));
    render(<PetVaccines petId={PET} species="dog" />);
    await screen.findByText("Antirrábica");
    await userEvent.click(screen.getByRole("button", { name: "Eliminar Antirrábica" }));
    const group = screen.getByRole("group", { name: /Confirmar eliminación/ });
    await userEvent.click(within(group).getByRole("button", { name: "Eliminar" }));
    expect(await within(group).findByRole("alert")).toBeInTheDocument();
  });

  it("opens the form prefilled when editing a dose", async () => {
    list = [vac({ name: "Óctuple", appliedOn: "2026-03-05", vetName: "Dra. Soto" })];
    stub();
    render(<PetVaccines petId={PET} species="dog" />);
    await userEvent.click(await screen.findByRole("button", { name: "Editar Óctuple" }));
    expect((screen.getByLabelText("Vacuna") as HTMLSelectElement).value).toBe("Óctuple");
    expect((screen.getByLabelText("Fecha de aplicación") as HTMLInputElement).value).toBe("2026-03-05");
    expect((screen.getByLabelText("Veterinario") as HTMLInputElement).value).toBe("Dra. Soto");
  });

  it("shows a load error with Reintentar", async () => {
    let fail = true;
    stub((c) => (c.method === "GET" && fail ? new Response(JSON.stringify({ detail: "boom", status: 500 }), { status: 500, headers: { "Content-Type": "application/problem+json" } }) : undefined));
    render(<PetVaccines petId={PET} species="dog" />);
    const retry = await screen.findByRole("button", { name: "Reintentar" });
    fail = false;
    await userEvent.click(retry);
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  });
});

const INTERNAL = "Antiparasitario interno (comprimido o jarabe)";
const COLLAR = "Collar antipulgas y garrapatas";
const EMPTY_DEWORMINGS = "Aún no registras desparasitantes. Agrega el primero para que te avisemos cuando toque el siguiente.";

/** A "YYYY-MM-DD" day `days` away from today (UTC calendar arithmetic, like the badges). */
function dayFromToday(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function dew(over: Partial<Vaccine> = {}): Vaccine {
  return vac({ id: "d1", name: INTERNAL, periodKind: "months", periodValue: 3, nextDueOn: dayFromToday(60), ...over });
}

describe("PetDewormings", () => {
  beforeEach(() => { calls = []; list = []; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows the empty text in the #desparasitantes section", async () => {
    stub();
    render(<PetDewormings petId={PET} species="dog" />);
    expect(await screen.findByText(EMPTY_DEWORMINGS)).toBeInTheDocument();
    expect(document.getElementById("desparasitantes")).not.toBeNull();
    expect(document.getElementById("vacunas")).toBeNull();
    expect(screen.getByRole("heading", { name: "Desparasitantes" })).toBeInTheDocument();
    expect(calls[0].url).toBe(`/api/backend/v1/pets/${PET}/dewormings`);
  });

  it("shows each product with its badge and a folded history", async () => {
    list = [
      dew({ id: "new", appliedOn: "2026-02-01", nextDueOn: dayFromToday(60) }),
      dew({ id: "old", appliedOn: "2025-11-01", status: "superseded", vetName: "Dra. Pérez" }),
      dew({ id: "soon", name: COLLAR, nextDueOn: dayFromToday(5), status: "due_soon" }),
      dew({ id: "today", name: "Interno y externo combinado", nextDueOn: dayFromToday(0), status: "due_soon" }),
      dew({ id: "late", name: "Antiparasitario externo (pipeta o comprimido)", nextDueOn: dayFromToday(-3), status: "overdue" }),
    ];
    stub();
    render(<PetDewormings petId={PET} species="dog" />);
    expect(await screen.findByText(INTERNAL)).toBeInTheDocument();
    expect(screen.getByText("Al día")).toBeInTheDocument();
    expect(screen.getByText("Vence en 5 días")).toBeInTheDocument();
    expect(screen.getByText("Vence hoy")).toBeInTheDocument();
    expect(screen.getByText("Vencida hace 3 días").closest(".status-badge")).toHaveClass("danger");
    expect(screen.queryByText(/Dra\. Pérez/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Ver aplicaciones anteriores (1)" }));
    expect(screen.getByText(/Dra\. Pérez/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ocultar aplicaciones anteriores" }));
    expect(screen.queryByText(/Dra\. Pérez/)).toBeNull();
  });

  it("deletes with inline confirmation", async () => {
    list = [dew()];
    stub();
    render(<PetDewormings petId={PET} species="dog" />);
    await screen.findByText(INTERNAL);
    await userEvent.click(screen.getByRole("button", { name: `Eliminar ${INTERNAL}` }));
    const group = screen.getByRole("group", { name: `Confirmar eliminación de ${INTERNAL}` });
    expect(within(group).getByText("¿Eliminar este registro? No se puede deshacer.")).toBeInTheDocument();
    list = [];
    await userEvent.click(within(group).getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText(EMPTY_DEWORMINGS)).toBeInTheDocument();
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe(`/api/backend/v1/pets/${PET}/dewormings/d1`);
  });

  it("offers the calendar only with a next date and the photo, never a certificate", async () => {
    list = [dew({ id: "a", hasPhoto: true }), dew({ id: "b", name: COLLAR, nextDueOn: undefined })];
    stub();
    render(<PetDewormings petId={PET} species="dog" />);
    await screen.findByText(INTERNAL);
    const calendar = screen.getAllByRole("link", { name: "Agregar al calendario" });
    expect(calendar).toHaveLength(1);
    expect(calendar[0]).toHaveAttribute("href", doseCalendarUrl("deworming", PET, "a"));
    expect(calendar[0]).toHaveAttribute("download");
    expect(screen.getByRole("link", { name: "Ver foto" })).toHaveAttribute("href", doseFileUrl("deworming", PET, "a", "photo"));
    expect(screen.queryByRole("link", { name: "Ver certificado" })).toBeNull();
  });

  it("opens the form with Registrar desparasitante and reloads after saving", async () => {
    stub();
    render(<PetDewormings petId={PET} species="dog" />);
    await screen.findByText(EMPTY_DEWORMINGS);
    await userEvent.click(screen.getByRole("button", { name: "Registrar desparasitante" }));
    expect(screen.queryByLabelText("Certificado")).toBeNull();
    fireEvent.change(screen.getByLabelText("Producto"), { target: { value: INTERNAL } });
    list = [dew()];
    await userEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    expect(await screen.findByText("Al día")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "POST")?.url).toBe(`/api/backend/v1/pets/${PET}/dewormings`);
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(2);
  });

  it("shows a signed application read-only", async () => {
    list = [dew({ locked: true, recordedByLabel: "Dra. Vera Soto, Clínica Sur" })];
    stub();
    render(<PetDewormings petId={PET} species="dog" />);
    await screen.findByText(INTERNAL);
    expect(screen.getByText("Registrado por Dra. Vera Soto, Clínica Sur (verificado)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Editar ${INTERNAL}` })).toBeNull();
    expect(screen.queryByRole("button", { name: `Eliminar ${INTERNAL}` })).toBeNull();
  });

  it("scrolls to the section when the url hash is #desparasitantes", async () => {
    const original = HTMLElement.prototype.scrollIntoView;
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    const previous = window.location.hash;
    window.location.hash = "#desparasitantes";
    try {
      stub();
      render(<PetDewormings petId={PET} species="dog" />);
      await screen.findByText(EMPTY_DEWORMINGS);
      await waitFor(() => expect(scroll).toHaveBeenCalled());
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
      window.location.hash = previous;
    }
  });
});
