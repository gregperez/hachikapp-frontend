import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONSULTATION_KINDS,
  attachmentUrl,
  consultationKindLabel,
  createConsultation,
  deleteAttachment,
  deleteConsultation,
  formatDecimal,
  listHistory,
  nowInSantiago,
  ownerCanDelete,
  ownerCanEdit,
  parseDecimal,
  updateConsultation,
  uploadAttachment,
  validateDecimal,
} from "@/lib/history";
import type { Consultation, ConsultationInput } from "@/lib/types";

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const envelope = <T,>(data: T) => ({ status: 200, message: "Ok", data });
const PET = "p 1";
const base = "/api/backend/v1/pets/p%201";

function consultation(over: Partial<Consultation> = {}): Consultation {
  return {
    id: "c1", petId: "p1", kind: "control", occurredOn: "2026-12-01", attachmentCount: 0, attachments: [],
    locked: false, deletable: true, version: 1, createdAt: "", updatedAt: "", ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("history API", () => {
  it("reads the first page without a cursor and the next one with it", async () => {
    const page = { data: [], limit: 20, hasNext: true, nextCursor: "abc+/=" };
    const fetchMock = stubFetch(200, envelope(page));
    expect(await listHistory(PET)).toEqual(page);
    expect(fetchMock.mock.calls[0][0]).toBe(`${base}/history`);
    await listHistory(PET, "abc+/=");
    expect(fetchMock.mock.calls[1][0]).toBe(`${base}/history?cursor=abc%2B%2F%3D`);
  });

  it("creates, updates and deletes consultations on the owner routes", async () => {
    const input: ConsultationInput = { kind: "illness", occurredOn: "2026-12-01", occurredTime: "10:30", weightKg: 12.5 };
    const fetchMock = stubFetch(201, envelope(consultation()));
    await createConsultation(PET, input);
    expect(fetchMock.mock.calls[0][0]).toBe(`${base}/consultations`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", body: JSON.stringify(input) });
    await updateConsultation(PET, "c 1", { ...input, version: 2 });
    expect(fetchMock.mock.calls[1][0]).toBe(`${base}/consultations/c%201`);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "PUT", body: JSON.stringify({ ...input, version: 2 }) });
    stubFetch(204, null);
    await deleteConsultation(PET, "c1");
    const deleteCall = (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(deleteCall[0]).toBe(`${base}/consultations/c1`);
    expect(deleteCall[1]).toMatchObject({ method: "DELETE" });
  });

  it("uploads one attachment as multipart field 'file' without a JSON content type", async () => {
    const attachment = { id: "a1", filename: "ficha.jpg", contentType: "image/jpeg", createdAt: "" };
    const fetchMock = stubFetch(201, envelope(attachment));
    const file = new File(["%PDF-1"], "examen.pdf", { type: "application/pdf" });
    expect(await uploadAttachment(PET, "c1", file)).toEqual(attachment);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${base}/consultations/c1/attachments`);
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    const sent = (init.body as FormData).get("file") as File;
    expect(sent.name).toBe("examen.pdf");
    expect(init.headers?.["Content-Type"]).toBeUndefined();
  });

  it("deletes an attachment and builds its download url", async () => {
    const fetchMock = stubFetch(204, null);
    await deleteAttachment(PET, "c1", "a 1");
    expect(fetchMock.mock.calls[0][0]).toBe(`${base}/consultations/c1/attachments/a%201`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "DELETE" });
    expect(attachmentUrl(PET, "c1", "a1")).toBe(`${base}/consultations/c1/attachments/a1`);
  });
});

describe("owner permissions", () => {
  it("edits only unsigned consultations and deletes only when the backend allows it", () => {
    expect(ownerCanEdit(consultation())).toBe(true);
    expect(ownerCanDelete(consultation())).toBe(true);
    const signed = consultation({ recordedByLabel: "Dra. Vera Soto, Clínica Sur", locked: true, deletable: false });
    expect(ownerCanEdit(signed)).toBe(false);
    expect(ownerCanDelete(signed)).toBe(false);
    // The signing vet lost its access: not locked any more, but still never editable by the owner.
    const orphan = consultation({ recordedByLabel: "Dra. Vera Soto, Clínica Sur", locked: false, deletable: true });
    expect(ownerCanEdit(orphan)).toBe(false);
    expect(ownerCanDelete(orphan)).toBe(true);
  });
});

describe("labels and values", () => {
  it("names every consultation kind in Spanish", () => {
    expect(CONSULTATION_KINDS.map((kind) => kind.value)).toEqual(["control", "illness", "emergency", "surgery", "exams", "dental", "grooming"]);
    expect(consultationKindLabel("control")).toBe("Control");
    expect(consultationKindLabel("emergency")).toBe("Urgencia");
    expect(consultationKindLabel("grooming")).toBe("Peluquería");
  });

  it("parses decimals with comma or point and rejects garbage", () => {
    expect(parseDecimal("")).toBeUndefined();
    expect(parseDecimal("  ")).toBeUndefined();
    expect(parseDecimal("12,5")).toBe(12.5);
    expect(parseDecimal("38.6")).toBe(38.6);
    expect(Number.isNaN(parseDecimal("12kg"))).toBe(true);
    expect(Number.isNaN(parseDecimal("1,2,3"))).toBe(true);
  });

  it("validates a typed decimal: number, decimal places and range", () => {
    expect(validateDecimal("", [0.01, 150], 2)).toBeNull();
    expect(validateDecimal("12,55", [0.01, 150], 2)).toBeNull();
    expect(validateDecimal("12.5", [0.01, 150], 2)).toBeNull();
    expect(validateDecimal("doce", [0.01, 150], 2)).toBe("number");
    expect(validateDecimal("12,555", [0.01, 150], 2)).toBe("decimals");
    expect(validateDecimal("38,55", [30, 45], 1)).toBe("decimals");
    expect(validateDecimal("38,5", [30, 45], 1)).toBeNull();
    expect(validateDecimal("151", [0.01, 150], 2)).toBe("range");
    expect(validateDecimal("0", [0.01, 150], 2)).toBe("range");
  });

  it("formats decimals the Chilean way", () => {
    expect(formatDecimal(12.5)).toBe("12,5");
    expect(formatDecimal(38)).toBe("38");
  });

  it("gives today and the current minute in Santiago", () => {
    // 2026-12-09 02:30 UTC is still 2026-12-08 23:30 in Santiago (UTC-3 in summer).
    expect(nowInSantiago(new Date("2026-12-09T02:30:00Z"))).toEqual({ day: "2026-12-08", time: "23:30" });
  });
});
