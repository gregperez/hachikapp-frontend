import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import {
  MAX_CERTIFICATE_BYTES,
  VACCINE_CATALOG,
  computeNextDue,
  createVaccine,
  deleteVaccine,
  deleteVaccineFile,
  groupBySeries,
  listVaccines,
  updateVaccine,
  uploadVaccineFile,
  vaccineCalendarUrl,
  vaccineFileUrl,
  vaccineStatusLabel,
} from "@/lib/vaccines";
import type { Vaccine, VaccineInput } from "@/lib/types";

const PET = "p-1";

function vaccine(overrides: Partial<Vaccine> = {}): Vaccine {
  return {
    id: "v1", petId: PET, name: "Antirrábica", appliedOn: "2026-01-10", periodKind: "yearly",
    nextDueOn: "2027-01-10", nextDueManual: false, hasPhoto: false, hasCertificate: false, locked: false,
    status: "up_to_date", version: 1, createdAt: "2026-01-10T10:00:00Z", updatedAt: "2026-01-10T10:00:00Z",
    ...overrides,
  };
}

function envelope<T>(data: T, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

describe("constants and catalog", () => {
  it("lists the suggested vaccines per species, all yearly", () => {
    expect(VACCINE_CATALOG.dog.map((v) => v.name)).toEqual(["Antirrábica", "Óctuple", "Séxtuple", "KC (tos de las perreras)"]);
    expect(VACCINE_CATALOG.cat.map((v) => v.name)).toEqual(["Antirrábica", "Triple felina", "Leucemia felina"]);
    for (const entry of [...VACCINE_CATALOG.dog, ...VACCINE_CATALOG.cat]) expect(entry.periodKind).toBe("yearly");
  });

  it("caps certificates at 5 MiB", () => {
    expect(MAX_CERTIFICATE_BYTES).toBe(5 * 1024 * 1024);
  });
});

describe("computeNextDue", () => {
  it("returns null for single doses and missing values", () => {
    expect(computeNextDue("2026-01-10", "single")).toBeNull();
    expect(computeNextDue("2026-01-10", "weeks")).toBeNull();
    expect(computeNextDue("2026-01-10", "months")).toBeNull();
  });

  it("adds weeks", () => {
    expect(computeNextDue("2026-01-10", "weeks", 3)).toBe("2026-01-31");
    expect(computeNextDue("2026-12-20", "weeks", 2)).toBe("2027-01-03");
    expect(computeNextDue("2026-01-10", "weeks", 52)).toBe("2027-01-09");
  });

  it("adds months clamping to the end of the month", () => {
    expect(computeNextDue("2026-01-31", "months", 1)).toBe("2026-02-28");
    expect(computeNextDue("2028-01-31", "months", 1)).toBe("2028-02-29");
    expect(computeNextDue("2026-10-15", "months", 3)).toBe("2027-01-15");
    expect(computeNextDue("2026-03-31", "months", 36)).toBe("2029-03-31");
    expect(computeNextDue("2026-08-31", "months", 6)).toBe("2027-02-28");
  });

  it("adds a year, handling leap days", () => {
    expect(computeNextDue("2026-01-10", "yearly")).toBe("2027-01-10");
    expect(computeNextDue("2028-02-29", "yearly")).toBe("2029-02-28");
    expect(computeNextDue("2027-02-28", "yearly")).toBe("2028-02-28");
  });
});

describe("vaccineStatusLabel", () => {
  const today = "2026-10-26";
  const label = (nextDueOn: string | undefined, status: Vaccine["status"] = "due_soon") =>
    vaccineStatusLabel(vaccine({ nextDueOn, status }), today);

  it("shows no badge for superseded doses and a fixed text for single ones", () => {
    expect(vaccineStatusLabel(vaccine({ status: "superseded" }), today)).toBe("");
    expect(vaccineStatusLabel(vaccine({ status: "single", periodKind: "single", nextDueOn: undefined }), today)).toBe("Dosis única");
  });

  it("counts days to the next dose", () => {
    expect(label("2026-10-26")).toBe("Vence hoy");
    expect(label("2026-10-27")).toBe("Vence en 1 día");
    expect(label("2026-11-09")).toBe("Vence en 14 días");
  });

  it("is up to date beyond the 14-day window or without a date", () => {
    expect(label("2026-11-10", "up_to_date")).toBe("Al día");
    expect(label(undefined, "up_to_date")).toBe("Al día");
  });

  it("counts overdue days", () => {
    expect(label("2026-10-25", "overdue")).toBe("Vencida hace 1 día");
    expect(label("2026-10-16", "overdue")).toBe("Vencida hace 10 días");
  });

  it("works across month and year boundaries", () => {
    expect(vaccineStatusLabel(vaccine({ nextDueOn: "2027-01-02" }), "2026-12-30")).toBe("Vence en 3 días");
    expect(vaccineStatusLabel(vaccine({ nextDueOn: "2026-12-30" }), "2027-01-02")).toBe("Vencida hace 3 días");
  });

  it("defaults today to the current date", () => {
    const soon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    expect(vaccineStatusLabel(vaccine({ nextDueOn: "2000-01-01" }))).toMatch(/^Vencida hace \d+ días$/);
    expect(typeof vaccineStatusLabel(vaccine({ nextDueOn: soon }))).toBe("string");
  });
});

describe("groupBySeries", () => {
  it("groups doses of the same vaccine ignoring case and spacing, newest first", () => {
    const a1 = vaccine({ id: "a1", name: "Antirrábica", appliedOn: "2025-01-10" });
    const a2 = vaccine({ id: "a2", name: "  antirrábica ", appliedOn: "2026-01-10" });
    const o1 = vaccine({ id: "o1", name: "Óctuple", appliedOn: "2026-05-01" });
    const a0 = vaccine({ id: "a0", name: "ANTIRRÁBICA", appliedOn: "2024-01-10" });
    const groups = groupBySeries([a1, o1, a2, a0]);
    expect(groups.map((g) => g.latest.id)).toEqual(["o1", "a2"]);
    expect(groups[1].history.map((v) => v.id)).toEqual(["a1", "a0"]);
    expect(groups[0].history).toEqual([]);
  });

  it("collapses internal whitespace", () => {
    const groups = groupBySeries([
      vaccine({ id: "1", name: "Triple  felina", appliedOn: "2026-01-01" }),
      vaccine({ id: "2", name: "triple felina", appliedOn: "2025-01-01" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].latest.id).toBe("1");
  });

  it("orders groups by the latest dose date and handles empty input", () => {
    expect(groupBySeries([])).toEqual([]);
    const groups = groupBySeries([
      vaccine({ id: "x", name: "A", appliedOn: "2026-02-01" }),
      vaccine({ id: "y", name: "B", appliedOn: "2026-03-01" }),
    ]);
    expect(groups.map((g) => g.latest.id)).toEqual(["y", "x"]);
  });
});

describe("urls", () => {
  it("builds proxy urls with encoded ids", () => {
    expect(vaccineFileUrl("p 1", "v/1", "photo")).toBe("/api/backend/v1/pets/p%201/vaccines/v%2F1/photo");
    expect(vaccineFileUrl(PET, "v1", "certificate")).toBe("/api/backend/v1/pets/p-1/vaccines/v1/certificate");
    expect(vaccineCalendarUrl(PET, "v1")).toBe("/api/backend/v1/pets/p-1/vaccines/v1/calendar.ics");
  });
});

describe("client", () => {
  afterEach(() => vi.unstubAllGlobals());

  const input: VaccineInput = { name: "Antirrábica", appliedOn: "2026-01-10", periodKind: "yearly" };

  it("lists vaccines from the envelope", async () => {
    const fetchMock = vi.fn(async () => envelope([vaccine()]));
    vi.stubGlobal("fetch", fetchMock);
    const list = await listVaccines(PET);
    expect(list).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/backend/v1/pets/p-1/vaccines", expect.anything());
  });

  it("creates and updates", async () => {
    const fetchMock = vi.fn(async () => envelope(vaccine(), 201));
    vi.stubGlobal("fetch", fetchMock);
    const created = await createVaccine(PET, input);
    expect(created.id).toBe("v1");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/pets/p-1/vaccines", expect.objectContaining({ method: "POST", body: JSON.stringify(input) }));
    await updateVaccine(PET, "v1", { ...input, version: 2 });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/pets/p-1/vaccines/v1", expect.objectContaining({ method: "PUT", body: JSON.stringify({ ...input, version: 2 }) }));
  });

  it("deletes", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await deleteVaccine(PET, "v1");
    expect(fetchMock).toHaveBeenCalledWith("/api/backend/v1/pets/p-1/vaccines/v1", expect.objectContaining({ method: "DELETE" }));
  });

  it("uploads the raw file with an encoded filename and its content type", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const file = new Blob(["%PDF-1.4"], { type: "application/pdf" }) as Blob & { name?: string };
    file.name = "Certificado niño.pdf";
    await uploadVaccineFile(PET, "v1", "certificate", file);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/backend/v1/pets/p-1/vaccines/v1/certificate");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(file);
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Filename"]).toBe(encodeURIComponent("Certificado niño.pdf"));
    expect(headers["Content-Type"]).toBe("application/pdf");
  });

  it("throws ApiError when an upload fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "The file is too large" }), { status: 413 })));
    const file = new Blob(["x"], { type: "image/png" });
    const error = await uploadVaccineFile(PET, "v1", "photo", file).catch((caught: unknown) => caught);
    expect(error instanceof ApiError).toBe(true);
    expect((error as ApiError).status).toBe(413);
  });

  it("deletes an attached file", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await deleteVaccineFile(PET, "v1", "certificate");
    expect(fetchMock).toHaveBeenCalledWith("/api/backend/v1/pets/p-1/vaccines/v1/certificate", expect.objectContaining({ method: "DELETE" }));
  });
});
