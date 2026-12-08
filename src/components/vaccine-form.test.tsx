import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedVaccine, Vaccine } from "@/lib/types";
import { VaccineForm } from "./vaccine-form";

const PET = "2f1c5a0e-6a43-4f8e-9a51-0c2f3f9b7d11";

function saved(over: Partial<Vaccine> = {}): Vaccine {
  return {
    id: "vac-1", petId: PET, name: "Antirrábica", appliedOn: "2026-01-31", periodKind: "yearly", nextDueOn: "2027-01-31",
    nextDueManual: false, hasPhoto: false, hasCertificate: false, status: "up_to_date", locked: false, version: 3,
    createdAt: "2026-01-31T10:00:00Z", updatedAt: "2026-01-31T10:00:00Z", ...over,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string, errors?: Array<{ field: string; code: string }>) {
  return new Response(JSON.stringify({ title: detail, detail, status, errors }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];

function stub(handler?: (call: Call) => Response | undefined) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url, method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    const special = handler?.(call);
    if (special) return special;
    if (call.url.endsWith("/photo") || call.url.endsWith("/certificate")) return new Response(null, { status: 204 });
    const body = typeof call.body === "string" ? JSON.parse(call.body) : {};
    return json(saved({ ...body }), call.method === "POST" ? 201 : 200);
  }));
}

function bodyOf(call: Call) {
  return JSON.parse(call.body as string);
}

function setDate(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function renderForm(over: { species?: string; vaccine?: Vaccine; preparePhoto?: (file: File) => Promise<Blob> } = {}) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(<VaccineForm petId={PET} species="dog" onSaved={onSaved} onCancel={onCancel} {...over} />);
  return { onSaved, onCancel };
}

describe("VaccineForm", () => {
  beforeEach(() => { calls = []; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("offers the species catalog plus Otra", () => {
    stub();
    renderForm({ species: "cat" });
    const options = Array.from((screen.getByLabelText("Vacuna") as HTMLSelectElement).options).map((o) => o.text);
    expect(options).toContain("Triple felina");
    expect(options).toContain("Otra");
    expect(options).not.toContain("Óctuple");
  });

  it("offers only Otra for other species", () => {
    stub();
    renderForm({ species: "rabbit" });
    expect(screen.getByLabelText("Nombre de la vacuna")).toBeInTheDocument();
  });

  it("choosing Antirrábica sets the period to Anual and computes the next dose", async () => {
    stub();
    renderForm();
    setDate("Fecha de aplicación", "2026-01-31");
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    expect((screen.getByLabelText("Periodicidad") as HTMLSelectElement).value).toBe("yearly");
    expect(screen.getByTestId("next-due")).toHaveTextContent("31 de enero de 2027");
  });

  it("does not override a period the user already changed", async () => {
    stub();
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Periodicidad"), "single");
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    expect((screen.getByLabelText("Periodicidad") as HTMLSelectElement).value).toBe("single");
  });

  it("Otra shows the free text field", async () => {
    stub();
    renderForm();
    expect(screen.queryByLabelText("Nombre de la vacuna")).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Otra");
    expect(screen.getByLabelText("Nombre de la vacuna")).toBeInTheDocument();
  });

  it("Cambiar fecha sets a manual date and Usar fecha calculada removes it", async () => {
    stub();
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    setDate("Fecha de aplicación", "2026-01-31");
    await userEvent.click(screen.getByRole("button", { name: "Cambiar fecha" }));
    setDate("Fecha de la próxima dosis", "2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(bodyOf(calls[0]).nextDueOn).toBe("2026-12-01");
  });

  it("Usar fecha calculada drops nextDueOn from the request", async () => {
    stub();
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    setDate("Fecha de aplicación", "2026-01-31");
    await userEvent.click(screen.getByRole("button", { name: "Cambiar fecha" }));
    setDate("Fecha de la próxima dosis", "2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "Usar fecha calculada" }));
    expect(screen.getByTestId("next-due")).toHaveTextContent("31 de enero de 2027");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(bodyOf(calls[0])).not.toHaveProperty("nextDueOn");
  });

  it("shows 422 field errors next to each field", async () => {
    stub((call) => call.method === "POST" ? problem(422, "Pet contains invalid fields", [
      { field: "name", code: "max" }, { field: "appliedOn", code: "future" }, { field: "vetName", code: "control" }, { field: "place", code: "invalid" },
    ]) : undefined);
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Es demasiado largo")).toBeInTheDocument();
    expect(screen.getByText("No puede ser una fecha futura")).toBeInTheDocument();
    expect(screen.getByText("Contiene caracteres no permitidos")).toBeInTheDocument();
    expect(screen.getByText("Fecha o valor no válido")).toBeInTheDocument();
  });

  it("shows the translated message on 409", async () => {
    stub((call) => call.method === "PUT" ? problem(409, "The vaccine was updated by someone else") : undefined);
    renderForm({ vaccine: saved() });
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Alguien más actualizó esta vacuna. Recarga para ver los cambios.")).toBeInTheDocument();
  });

  it("rejects a 6 MB certificate without posting", async () => {
    stub();
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    const big = new File([new Uint8Array(6 * 1024 * 1024)], "cert.pdf", { type: "application/pdf" });
    await userEvent.upload(screen.getByLabelText("Certificado"), big);
    expect(await screen.findByText("El certificado supera el tamaño máximo (5 MB).")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(calls).toHaveLength(0);
  });

  it("posts first and then uploads photo and certificate", async () => {
    stub();
    const { onSaved } = renderForm({ preparePhoto: async () => new Blob(["jpg"], { type: "image/jpeg" }) });
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.upload(screen.getByLabelText("Foto"), new File(["x"], "foto.png", { type: "image/png" }));
    await userEvent.upload(screen.getByLabelText("Certificado"), new File(["%PDF-1"], "cert.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST /api/backend/v1/pets/${PET}/vaccines`,
      `PUT /api/backend/v1/pets/${PET}/vaccines/vac-1/photo`,
      `PUT /api/backend/v1/pets/${PET}/vaccines/vac-1/certificate`,
    ]);
  });

  it("warns when the upload fails and still calls onSaved", async () => {
    stub((call) => call.url.endsWith("/certificate") ? problem(500, "boom") : undefined);
    const { onSaved } = renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.upload(screen.getByLabelText("Certificado"), new File(["%PDF-1"], "cert.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("La vacuna quedó guardada, pero no pudimos subir el archivo. Inténtalo de nuevo desde Editar.")).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "vac-1" }), { uploadFailed: true });
  });

  it.each([
    [413, "The file is too large", "El archivo es demasiado grande."],
    [422, "The file must be a PDF, JPEG or PNG", "El archivo debe ser PDF, JPEG o PNG."],
  ])("shows the specific message when the upload answers %i", async (status, detail, text) => {
    stub((call) => call.url.endsWith("/certificate") ? problem(status, detail, status === 422 ? [{ field: "file", code: "format" }] : undefined) : undefined);
    const { onSaved } = renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.upload(screen.getByLabelText("Certificado"), new File(["%PDF-1"], "cert.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText("La vacuna quedó guardada, pero no pudimos subir el archivo. Inténtalo de nuevo desde Editar.")).toBeNull();
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "vac-1" }), { uploadFailed: true, uploadMessage: text });
  });

  it("reports uploadFailed false on success", async () => {
    stub();
    const { onSaved } = renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "vac-1" }), { uploadFailed: false });
  });

  it("still uploads the certificate when the photo upload fails", async () => {
    stub((call) => call.url.endsWith("/photo") ? problem(500, "boom") : undefined);
    const { onSaved } = renderForm({ preparePhoto: async () => new Blob(["jpg"], { type: "image/jpeg" }) });
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.upload(screen.getByLabelText("Foto"), new File(["x"], "foto.png", { type: "image/png" }));
    await userEvent.upload(screen.getByLabelText("Certificado"), new File(["%PDF-1"], "cert.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.map((c) => c.url)).toEqual([
      `/api/backend/v1/pets/${PET}/vaccines`,
      `/api/backend/v1/pets/${PET}/vaccines/vac-1/photo`,
      `/api/backend/v1/pets/${PET}/vaccines/vac-1/certificate`,
    ]);
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "vac-1" }), { uploadFailed: true });
  });

  it("disables Guardar while the photo is being prepared", async () => {
    stub();
    let finish: (blob: Blob) => void = () => {};
    const pending = new Promise<Blob>((resolve) => { finish = resolve; });
    renderForm({ preparePhoto: () => pending });
    await userEvent.upload(screen.getByLabelText("Foto"), new File(["x"], "foto.png", { type: "image/png" }));
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
    finish(new Blob(["jpg"], { type: "image/jpeg" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).not.toBeDisabled());
  });

  it("keeps the certificate error when the server answers 422", async () => {
    stub((call) => call.method === "POST" ? problem(422, "invalid", [{ field: "name", code: "max" }]) : undefined);
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.upload(screen.getByLabelText("Certificado"), new File([new Uint8Array(6 * 1024 * 1024)], "cert.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(calls).toHaveLength(0);
    expect(screen.getByText("El certificado supera el tamaño máximo (5 MB).")).toBeInTheDocument();
  });

  it("shows the generic message when a 422 maps to no visible field", async () => {
    stub((call) => call.method === "POST" ? problem(422, "The request is invalid", [{ field: "periodValue", code: "range" }]) : undefined);
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Guardando…")).not.toBeInTheDocument());
    expect(screen.queryByText("Revisa los datos marcados.")).not.toBeInTheDocument();
  });

  it("resets the manual next dose when the period becomes single", async () => {
    stub();
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    setDate("Fecha de aplicación", "2026-01-31");
    await userEvent.click(screen.getByRole("button", { name: "Cambiar fecha" }));
    setDate("Fecha de la próxima dosis", "2026-12-01");
    await userEvent.selectOptions(screen.getByLabelText("Periodicidad"), "single");
    expect(screen.queryByLabelText("Fecha de la próxima dosis")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(bodyOf(calls[0])).not.toHaveProperty("nextDueOn");
  });

  it("sends the version when editing and shows current file presence", async () => {
    stub();
    const { onSaved } = renderForm({ vaccine: saved({ hasCertificate: true }) });
    expect(screen.getByText("Ya tiene certificado")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls[0].method).toBe("PUT");
    expect(calls[0].url).toBe(`/api/backend/v1/pets/${PET}/vaccines/vac-1`);
    expect(bodyOf(calls[0]).version).toBe(3);
  });

  it("requires a name and the period number before posting", async () => {
    stub();
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Otra");
    await userEvent.selectOptions(screen.getByLabelText("Periodicidad"), "weeks");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(screen.getByText("Completa este campo")).toBeInTheDocument();
    expect(screen.getByText("Revisa el valor")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("calls onCancel", async () => {
    stub();
    const { onCancel } = renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("owner mode keeps the vet name and place fields", () => {
    stub();
    renderForm();
    expect(screen.getByLabelText("Veterinario")).toBeInTheDocument();
    expect(screen.getByLabelText("Lugar")).toBeInTheDocument();
  });
});

function sharedDose(over: Partial<SharedVaccine> = {}): SharedVaccine {
  return {
    id: "vac-1", name: "Antirrábica", appliedOn: "2026-01-31", periodKind: "yearly", nextDueOn: "2027-01-31", nextDueManual: false,
    vetName: "Dra. Vera Soto", place: "Clínica Sur", hasPhoto: false, hasCertificate: false, locked: true,
    recordedByLabel: "Dra. Vera Soto, Clínica Sur", signedByMe: true, status: "up_to_date", version: 4, ...over,
  };
}

function renderSigned(vaccine?: SharedVaccine) {
  const onSaved = vi.fn();
  render(
    <VaccineForm
      signed
      petId={PET}
      species="dog"
      vaccine={vaccine}
      onSaved={onSaved}
      onCancel={() => {}}
      preparePhoto={async () => new Blob(["jpg"], { type: "image/jpeg" })}
    />,
  );
  return { onSaved };
}

describe("VaccineForm signed by a vet", () => {
  beforeEach(() => { calls = []; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("hides the vet name and place: the server fills them", () => {
    stub();
    renderSigned();
    expect(screen.queryByLabelText("Veterinario")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Lugar")).not.toBeInTheDocument();
  });

  it("creates through the shared route without vetName or place, then uploads to the shared file routes", async () => {
    stub();
    const { onSaved } = renderSigned();
    await userEvent.selectOptions(screen.getByLabelText("Vacuna"), "Antirrábica");
    await userEvent.upload(screen.getByLabelText("Foto"), new File(["x"], "foto.png", { type: "image/png" }));
    await userEvent.upload(screen.getByLabelText("Certificado"), new File(["%PDF-1"], "cert.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST /api/backend/v1/shared/pets/${PET}/vaccines`,
      `PUT /api/backend/v1/shared/pets/${PET}/vaccines/vac-1/photo`,
      `PUT /api/backend/v1/shared/pets/${PET}/vaccines/vac-1/certificate`,
    ]);
    const body = bodyOf(calls[0]);
    expect(body).not.toHaveProperty("vetName");
    expect(body).not.toHaveProperty("place");
    expect(body).toEqual({ name: "Antirrábica", appliedOn: body.appliedOn, periodKind: "yearly" });
  });

  it("updates a dose it signed through the shared route with its version and no vet fields", async () => {
    stub();
    const { onSaved } = renderSigned(sharedDose());
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls[0].method).toBe("PUT");
    expect(calls[0].url).toBe(`/api/backend/v1/shared/pets/${PET}/vaccines/vac-1`);
    const body = bodyOf(calls[0]);
    expect(body.version).toBe(4);
    expect(body).not.toHaveProperty("vetName");
    expect(body).not.toHaveProperty("place");
  });
});
