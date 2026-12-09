import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Consultation, SharedConsultation } from "@/lib/types";
import { CONSULTATION_HELP, ConsultationForm } from "./consultation-form";

const PET = "2f1c5a0e-6a43-4f8e-9a51-0c2f3f9b7d11";
const base = `/api/backend/v1/pets/${PET}`;
const sharedBase = `/api/backend/v1/shared/pets/${PET}`;

function saved(over: Partial<Consultation> = {}): Consultation {
  return {
    id: "c1", petId: PET, kind: "control", occurredOn: "2026-12-01", attachmentCount: 0, attachments: [],
    locked: false, deletable: true, version: 3, createdAt: "", updatedAt: "", ...over,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string, errors?: Array<{ field: string; code: string }>, code?: string) {
  return new Response(JSON.stringify({ title: detail, detail, status, errors, code }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let uploaded: number;

function stub(handler?: (call: Call) => Response | undefined) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url, method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    const special = handler?.(call);
    if (special) return special;
    if (call.method === "DELETE") return new Response(null, { status: 204 });
    if (call.url.endsWith("/attachments")) {
      const file = (call.body as FormData).get("file") as File;
      uploaded += 1;
      return json({ id: `a${uploaded}`, filename: file.name, contentType: file.type, createdAt: "" }, 201);
    }
    const body = typeof call.body === "string" ? JSON.parse(call.body) : {};
    return json(saved({ ...body }), call.method === "POST" ? 201 : 200);
  }));
}

function bodyOf(call: Call | undefined) {
  return JSON.parse(call?.body as string);
}

function setValue(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

const prepared = async (file: File) => new Blob([`small-${file.name}`], { type: "image/jpeg" });

type Over = { consultation?: Consultation; preparePhoto?: (file: File) => Promise<Blob> };

function renderForm(over: Over = {}) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  render(<ConsultationForm petId={PET} onSaved={onSaved} onCancel={onCancel} preparePhoto={prepared} {...over} />);
  return { onSaved, onCancel };
}

async function fillMinimum() {
  await userEvent.selectOptions(screen.getByLabelText("Tipo"), "illness");
  setValue("Fecha", "2026-12-01");
}

describe("ConsultationForm", () => {
  beforeEach(() => { calls = []; uploaded = 0; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows the help text and every field, with the time optional", () => {
    stub();
    renderForm();
    expect(screen.getByText(CONSULTATION_HELP)).toBeInTheDocument();
    expect(CONSULTATION_HELP).toBe("Si no quieres llenar todo, sube fotos de la ficha o los exámenes.");
    for (const label of ["Tipo", "Fecha", "Hora (opcional)", "Doctor", "Lugar", "Peso (kg)", "Temperatura (°C)", "Observaciones", "Diagnóstico", "Orden médica", "Adjuntos"]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    }
    const kinds = Array.from((screen.getByLabelText("Tipo") as HTMLSelectElement).options).map((option) => option.text);
    expect(kinds).toEqual(["Elige el tipo", "Control", "Enfermedad", "Urgencia", "Cirugía", "Exámenes", "Dental", "Peluquería"]);
    expect(screen.getByLabelText("Adjuntos")).toHaveAttribute("multiple");
    // Form ids carry their own prefix so they never clash with the vaccine or deworming forms.
    expect(screen.getByLabelText("Fecha").id).toBe("consultation-date");
  });

  it("only the type and the date are required: posts just them", async () => {
    stub();
    const { onSaved } = renderForm();
    await fillMinimum();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${base}/consultations`);
    expect(bodyOf(calls[0])).toEqual({ kind: "illness", occurredOn: "2026-12-01" });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), { uploadFailed: false });
  });

  it("asks for the type before posting", async () => {
    stub();
    renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(screen.getByLabelText("Tipo")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Completa este campo")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("sends every filled field, with decimals written with a comma", async () => {
    stub();
    const { onSaved } = renderForm();
    await fillMinimum();
    setValue("Hora (opcional)", "10:30");
    await userEvent.type(screen.getByLabelText("Doctor"), "Dra. Pérez");
    await userEvent.type(screen.getByLabelText("Lugar"), "Clínica Ñuñoa");
    await userEvent.type(screen.getByLabelText("Peso (kg)"), "12,5");
    await userEvent.type(screen.getByLabelText("Temperatura (°C)"), "38.6");
    await userEvent.type(screen.getByLabelText("Observaciones"), "Decaído");
    await userEvent.type(screen.getByLabelText("Diagnóstico"), "Otitis");
    await userEvent.type(screen.getByLabelText("Orden médica"), "Gotas");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(bodyOf(calls[0])).toEqual({
      kind: "illness", occurredOn: "2026-12-01", occurredTime: "10:30", doctorName: "Dra. Pérez", place: "Clínica Ñuñoa",
      weightKg: 12.5, temperatureC: 38.6, observations: "Decaído", diagnosis: "Otitis", medicalOrder: "Gotas",
    });
  });

  it.each([
    ["Peso (kg)", "0", "Debe estar entre 0,01 y 150 kg"],
    ["Peso (kg)", "151", "Debe estar entre 0,01 y 150 kg"],
    ["Peso (kg)", "doce", "Escribe un número, por ejemplo 12,5"],
    ["Peso (kg)", "12,345", "Usa como máximo 2 decimales"],
    ["Temperatura (°C)", "treinta", "Escribe un número, por ejemplo 38,5"],
    ["Temperatura (°C)", "38,55", "Usa como máximo 1 decimal"],
    ["Temperatura (°C)", "29,9", "Debe estar entre 30 y 45 °C"],
    ["Temperatura (°C)", "45,1", "Debe estar entre 30 y 45 °C"],
  ])("checks %s (%s)", async (label, value, message) => {
    stub();
    renderForm();
    await fillMinimum();
    await userEvent.type(screen.getByLabelText(label), value);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
    expect(calls).toHaveLength(0);
  });

  it("rejects a future date and one before 1980", async () => {
    stub();
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText("Tipo"), "control");
    setValue("Fecha", "2999-01-01");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(screen.getByText("No puede ser una fecha futura")).toBeInTheDocument();
    setValue("Fecha", "1979-12-31");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(screen.getByText("La fecha debe ser de 1980 o posterior")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("shows 422 field errors next to each field", async () => {
    stub((call) => call.method === "POST" ? problem(422, "Consultation contains invalid fields", [{ field: "occurredTime", code: "future" }, { field: "diagnosis", code: "max" }]) : undefined);
    const { onSaved } = renderForm();
    await fillMinimum();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Revisa los datos marcados.")).toBeInTheDocument();
    expect(screen.getByLabelText("Hora (opcional)")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Diagnóstico")).toHaveAttribute("aria-invalid", "true");
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("shows the translated message when the pet reached 500 consultations", async () => {
    stub((call) => call.method === "POST" ? problem(409, "The pet already has 500 consultations") : undefined);
    renderForm();
    await fillMinimum();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Esta mascota ya tiene 500 consultas registradas.")).toBeInTheDocument();
  });

  it("uploads several attachments after saving, shrinking images and keeping PDFs as they are", async () => {
    stub();
    const preparePhoto = vi.fn(prepared);
    const { onSaved } = renderForm({ preparePhoto });
    await fillMinimum();
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [
      new File(["big-photo"], "ficha.png", { type: "image/png" }),
      new File(["%PDF-1"], "examen.pdf", { type: "application/pdf" }),
    ]);
    const pending = screen.getByRole("list", { name: "Archivos por subir" });
    expect(within(pending).getByText("ficha.jpg")).toBeInTheDocument();
    expect(within(pending).getByText("examen.pdf")).toBeInTheDocument();
    expect(preparePhoto).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST ${base}/consultations`,
      `POST ${base}/consultations/c1/attachments`,
      `POST ${base}/consultations/c1/attachments`,
    ]);
    const image = (calls[1].body as FormData).get("file") as File;
    expect(image.name).toBe("ficha.jpg");
    expect(image.type).toBe("image/jpeg");
    expect(await image.text()).toBe("small-ficha.png");
    const pdf = (calls[2].body as FormData).get("file") as File;
    expect(pdf.name).toBe("examen.pdf");
    expect(await pdf.text()).toBe("%PDF-1");
    const [result, outcome] = onSaved.mock.calls[0];
    expect(outcome).toEqual({ uploadFailed: false });
    expect(result.attachmentCount).toBe(2);
    expect(result.attachments.map((a: { filename: string }) => a.filename)).toEqual(["ficha.jpg", "examen.pdf"]);
  });

  it("can drop a selected file before saving", async () => {
    stub();
    renderForm();
    await fillMinimum();
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [new File(["%PDF-1"], "examen.pdf", { type: "application/pdf" })]);
    await userEvent.click(screen.getByRole("button", { name: "Quitar examen.pdf" }));
    expect(screen.queryByText("examen.pdf")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls).toHaveLength(1));
  });

  it("keeps the consultation saved and says which file failed and why", async () => {
    stub((call) => {
      if (!call.url.endsWith("/attachments")) return undefined;
      const name = ((call.body as FormData).get("file") as File).name;
      if (name === "grande.pdf") return problem(413, "The file is too large");
      if (name === "caido.pdf") return problem(500, "boom");
      return undefined;
    });
    const { onSaved } = renderForm();
    await fillMinimum();
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [
      new File(["%PDF-1"], "grande.pdf", { type: "application/pdf" }),
      new File(["%PDF-1"], "bien.pdf", { type: "application/pdf" }),
      new File(["%PDF-1"], "caido.pdf", { type: "application/pdf" }),
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const message = "La consulta quedó guardada, pero no pudimos subir grande.pdf (El archivo es demasiado grande.) ni caido.pdf (no se pudo enviar). Vuelve a elegir esos archivos para intentarlo de nuevo.";
    expect(screen.getByText(message)).toBeInTheDocument();
    const [result, outcome] = onSaved.mock.calls[0];
    expect(outcome).toEqual({ uploadFailed: true, uploadMessage: message });
    expect(result.id).toBe("c1");
    expect(result.attachments.map((a: { filename: string }) => a.filename)).toEqual(["bien.pdf"]);
  });

  it("never points to Editar when an upload fails while editing", async () => {
    stub((call) => call.url.endsWith("/attachments") ? problem(500, "boom") : undefined);
    const { onSaved } = renderForm({ consultation: saved() });
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [new File(["%PDF-1"], "a.pdf", { type: "application/pdf" })]);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const { uploadMessage } = onSaved.mock.calls[0][1];
    expect(uploadMessage).toBe("La consulta quedó guardada, pero no pudimos subir a.pdf (no se pudo enviar). Vuelve a elegir esos archivos para intentarlo de nuevo.");
    expect(uploadMessage).not.toMatch(/Editar/);
  });

  it("rejects a file that is neither an image nor a PDF and a PDF over 5 MB, without uploading them", async () => {
    stub();
    renderForm();
    await fillMinimum();
    const input = screen.getByLabelText("Adjuntos");
    const big = new File(["%PDF-1"], "pesado.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 6 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [new File(["x"], "notas.txt", { type: "text/plain" }), big] } });
    expect(await screen.findByText(/notas\.txt: El archivo debe ser JPEG, PNG o PDF\./)).toBeInTheDocument();
    expect(screen.getByText(/pesado\.pdf: El PDF supera el tamaño máximo \(5 MB\)\./)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Archivos por subir" })).toBeNull();
  });

  it("explains an image that cannot be read", async () => {
    stub();
    renderForm({ preparePhoto: async () => { throw new Error("No pudimos leer esa imagen."); } });
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [new File(["x"], "rota.png", { type: "image/png" })]);
    expect(await screen.findByText("rota.png: No pudimos leer esa imagen.")).toBeInTheDocument();
  });

  it("disables Guardar while images are being prepared", async () => {
    stub();
    let finish: (blob: Blob) => void = () => {};
    const pending = new Promise<Blob>((resolve) => { finish = resolve; });
    renderForm({ preparePhoto: () => pending });
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [new File(["x"], "ficha.png", { type: "image/png" })]);
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
    finish(new Blob(["jpg"], { type: "image/jpeg" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).not.toBeDisabled());
  });

  it("allows at most 10 attachments per consultation, counting the ones already uploaded", async () => {
    stub();
    const attachments = Array.from({ length: 9 }, (_, i) => ({ id: `old${i}`, filename: `old${i}.pdf`, contentType: "application/pdf" as const, createdAt: "" }));
    renderForm({ consultation: saved({ attachments, attachmentCount: 9 }) });
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [
      new File(["%PDF-1"], "uno.pdf", { type: "application/pdf" }),
      new File(["%PDF-1"], "dos.pdf", { type: "application/pdf" }),
    ]);
    expect(screen.getByText("Puedes adjuntar hasta 10 archivos por consulta.")).toBeInTheDocument();
    const pending = screen.getByRole("list", { name: "Archivos por subir" });
    expect(within(pending).getByText("uno.pdf")).toBeInTheDocument();
    expect(within(pending).queryByText("dos.pdf")).toBeNull();
  });

  it("edits with the version, prefilled, and clears what was emptied", async () => {
    stub();
    const consultation = saved({
      kind: "surgery", occurredOn: "2026-11-02", occurredTime: "09:15", doctorName: "Dr. Soto", place: "Clínica Sur",
      weightKg: 12.5, temperatureC: 38, diagnosis: "Esterilización",
    });
    const { onSaved } = renderForm({ consultation });
    expect(screen.getByLabelText("Tipo")).toHaveValue("surgery");
    expect(screen.getByLabelText("Fecha")).toHaveValue("2026-11-02");
    expect(screen.getByLabelText("Hora (opcional)")).toHaveValue("09:15");
    expect(screen.getByLabelText("Peso (kg)")).toHaveValue("12,5");
    expect(screen.getByLabelText("Temperatura (°C)")).toHaveValue("38");
    await userEvent.clear(screen.getByLabelText("Diagnóstico"));
    setValue("Hora (opcional)", "");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls[0]).toMatchObject({ method: "PUT", url: `${base}/consultations/c1` });
    expect(bodyOf(calls[0])).toEqual({
      kind: "surgery", occurredOn: "2026-11-02", doctorName: "Dr. Soto", place: "Clínica Sur", weightKg: 12.5, temperatureC: 38, version: 3,
    });
  });

  it("lists the files already attached when editing and deletes one", async () => {
    stub();
    const attachments = [
      { id: "a1", filename: "ficha.jpg", contentType: "image/jpeg" as const, createdAt: "" },
      { id: "a2", filename: "examen.pdf", contentType: "application/pdf" as const, createdAt: "" },
    ];
    renderForm({ consultation: saved({ attachments, attachmentCount: 2 }) });
    expect(screen.getByRole("link", { name: "ficha.jpg" })).toHaveAttribute("href", `${base}/consultations/c1/attachments/a1`);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar adjunto ficha.jpg" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "ficha.jpg" })).toBeNull());
    expect(calls).toEqual([expect.objectContaining({ method: "DELETE", url: `${base}/consultations/c1/attachments/a1` })]);
    expect(screen.getByRole("link", { name: "examen.pdf" })).toBeInTheDocument();
  });

  it("calls onCancel", async () => {
    stub();
    const { onCancel } = renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe("ConsultationForm signed by a vet", () => {
  beforeEach(() => { calls = []; uploaded = 0; });
  afterEach(() => { vi.unstubAllGlobals(); });

  function sharedSaved(over: Partial<SharedConsultation> = {}): SharedConsultation {
    return {
      id: "c9", kind: "control", occurredOn: "2026-12-01", attachmentCount: 0, attachments: [], version: 2,
      recordedByLabel: "Dra. Vera Soto, Clínica Sur", doctorName: "Dra. Vera Soto", place: "Clínica Sur", signedByMe: true, ...over,
    };
  }

  it("hides doctor and place: the server signs it, and uses the shared routes", async () => {
    stub((call) => call.method === "POST" && call.url.endsWith("/consultations") ? json(sharedSaved(), 201) : undefined);
    const onSaved = vi.fn();
    render(<ConsultationForm signed petId={PET} onSaved={onSaved} onCancel={() => {}} preparePhoto={prepared} />);
    expect(screen.queryByLabelText("Doctor")).toBeNull();
    expect(screen.queryByLabelText("Lugar")).toBeNull();
    await fillMinimum();
    await userEvent.upload(screen.getByLabelText("Adjuntos"), [new File(["%PDF-1"], "examen.pdf", { type: "application/pdf" })]);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST ${sharedBase}/consultations`,
      `POST ${sharedBase}/consultations/c9/attachments`,
    ]);
    expect(bodyOf(calls[0])).toEqual({ kind: "illness", occurredOn: "2026-12-01" });
  });

  it("updates a consultation it signed through the shared route with its version", async () => {
    stub();
    const onSaved = vi.fn();
    render(<ConsultationForm signed petId={PET} consultation={sharedSaved()} onSaved={onSaved} onCancel={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls[0]).toMatchObject({ method: "PUT", url: `${sharedBase}/consultations/c9` });
    expect(bodyOf(calls[0])).toEqual({ kind: "control", occurredOn: "2026-12-01", version: 2 });
  });
});
