import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEWORMER_CATALOG,
  DOSE_PERIOD_KINDS,
  catalogFor,
  computeNextDue,
  createDose,
  deleteDose,
  deleteDoseFile,
  doseCalendarUrl,
  doseFileUrl,
  doseStatusLabel,
  groupBySeries,
  hasCertificate,
  listDoses,
  updateDose,
  uploadDoseFile,
} from "@/lib/doses";
import { VACCINE_CATALOG } from "@/lib/vaccines";
import type { Vaccine, VaccineInput } from "@/lib/types";

const PET = "p-1";

function dose(overrides: Partial<Vaccine> = {}): Vaccine {
  return {
    id: "d1", petId: PET, name: "Antiparasitario interno (comprimido o jarabe)", appliedOn: "2026-01-10", periodKind: "months", periodValue: 3,
    nextDueOn: "2026-04-10", nextDueManual: false, hasPhoto: false, hasCertificate: false, locked: false,
    status: "up_to_date", version: 1, createdAt: "2026-01-10T10:00:00Z", updatedAt: "2026-01-10T10:00:00Z",
    ...overrides,
  };
}

function envelope<T>(data: T, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

describe("deworming catalog", () => {
  const suggested = [
    { name: "Antiparasitario interno (comprimido o jarabe)", periodKind: "months", periodValue: 3 },
    { name: "Antiparasitario externo (pipeta o comprimido)", periodKind: "months", periodValue: 1 },
    { name: "Collar antipulgas y garrapatas", periodKind: "months", periodValue: 6 },
    { name: "Interno y externo combinado", periodKind: "months", periodValue: 1 },
  ];

  it("suggests the same generic products, with their period, for dogs and cats", () => {
    expect(DEWORMER_CATALOG.dog).toEqual(suggested);
    expect(DEWORMER_CATALOG.cat).toEqual(suggested);
  });

  it("offers no suggestion for other species", () => {
    expect(catalogFor("deworming", "other")).toEqual([]);
    expect(catalogFor("deworming", "rabbit")).toEqual([]);
    expect(catalogFor("deworming", "dog")).toEqual(suggested);
    expect(catalogFor("deworming", "cat")).toEqual(suggested);
  });

  it("keeps the vaccine catalog per species", () => {
    expect(catalogFor("vaccine", "dog")).toBe(VACCINE_CATALOG.dog);
    expect(catalogFor("vaccine", "cat")).toBe(VACCINE_CATALOG.cat);
    expect(catalogFor("vaccine", "other")).toEqual([]);
  });
});

describe("kind rules", () => {
  it("dewormings repeat: no single dose", () => {
    expect(DOSE_PERIOD_KINDS.deworming).toEqual(["weeks", "months", "yearly"]);
    expect(DOSE_PERIOD_KINDS.vaccine).toEqual(["single", "weeks", "months", "yearly"]);
  });

  it("only vaccines have a certificate", () => {
    expect(hasCertificate("vaccine")).toBe(true);
    expect(hasCertificate("deworming")).toBe(false);
  });
});

describe("computeNextDue for the deworming periods (same rule as the backend)", () => {
  it("adds the suggested months, clamping to the end of the month", () => {
    expect(computeNextDue("2026-01-31", "months", 1)).toBe("2026-02-28");
    expect(computeNextDue("2028-01-31", "months", 1)).toBe("2028-02-29");
    expect(computeNextDue("2026-11-30", "months", 3)).toBe("2027-02-28");
    expect(computeNextDue("2026-08-31", "months", 6)).toBe("2027-02-28");
  });

  it("adds weeks and years", () => {
    expect(computeNextDue("2026-12-09", "weeks", 4)).toBe("2027-01-06");
    expect(computeNextDue("2028-02-29", "yearly")).toBe("2029-02-28");
  });
});

describe("doseStatusLabel", () => {
  const today = "2026-12-09";

  it("shows the badges of the spec", () => {
    expect(doseStatusLabel(dose({ nextDueOn: "2027-03-09" }), today)).toBe("Al día");
    expect(doseStatusLabel(dose({ nextDueOn: "2026-12-12", status: "due_soon" }), today)).toBe("Vence en 3 días");
    expect(doseStatusLabel(dose({ nextDueOn: "2026-12-09", status: "due_soon" }), today)).toBe("Vence hoy");
    expect(doseStatusLabel(dose({ nextDueOn: "2026-12-01", status: "overdue" }), today)).toBe("Vencida hace 8 días");
    expect(doseStatusLabel(dose({ status: "superseded" }), today)).toBe("");
  });
});

describe("groupBySeries for products", () => {
  it("groups applications of the same product, newest first", () => {
    const groups = groupBySeries([
      dose({ id: "old", appliedOn: "2026-01-10" }),
      dose({ id: "collar", name: "Collar antipulgas y garrapatas", appliedOn: "2026-02-01" }),
      dose({ id: "new", appliedOn: "2026-04-10" }),
    ]);
    expect(groups.map((g) => g.latest.id)).toEqual(["new", "collar"]);
    expect(groups[0].history.map((d) => d.id)).toEqual(["old"]);
  });
});

describe("urls by kind", () => {
  it("builds the deworming proxy urls with encoded ids", () => {
    expect(doseFileUrl("deworming", "p 1", "d/1", "photo")).toBe("/api/backend/v1/pets/p%201/dewormings/d%2F1/photo");
    expect(doseCalendarUrl("deworming", PET, "d1")).toBe("/api/backend/v1/pets/p-1/dewormings/d1/calendar.ics");
  });

  it("keeps the vaccine urls", () => {
    expect(doseFileUrl("vaccine", PET, "v1", "certificate")).toBe("/api/backend/v1/pets/p-1/vaccines/v1/certificate");
    expect(doseCalendarUrl("vaccine", PET, "v1")).toBe("/api/backend/v1/pets/p-1/vaccines/v1/calendar.ics");
  });
});

describe("client by kind", () => {
  afterEach(() => vi.unstubAllGlobals());

  const input: VaccineInput = { name: "Collar antipulgas y garrapatas", appliedOn: "2026-12-01", periodKind: "months", periodValue: 6 };

  it("lists, creates, updates and deletes dewormings", async () => {
    const fetchMock = vi.fn(async () => envelope([dose()]));
    vi.stubGlobal("fetch", fetchMock);
    expect(await listDoses("deworming", PET)).toHaveLength(1);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/pets/p-1/dewormings", expect.anything());

    fetchMock.mockImplementation(async () => envelope(dose(), 201));
    expect((await createDose("deworming", PET, input)).id).toBe("d1");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/pets/p-1/dewormings", expect.objectContaining({ method: "POST", body: JSON.stringify(input) }));
    await updateDose("deworming", PET, "d1", { ...input, version: 2 });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/pets/p-1/dewormings/d1", expect.objectContaining({ method: "PUT", body: JSON.stringify({ ...input, version: 2 }) }));

    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
    await deleteDose("deworming", PET, "d1");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/pets/p-1/dewormings/d1", expect.objectContaining({ method: "DELETE" }));
    await deleteDoseFile("deworming", PET, "d1", "photo");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/pets/p-1/dewormings/d1/photo", expect.objectContaining({ method: "DELETE" }));
  });

  it("uploads a deworming photo with its name and type", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["jpg"], "pipeta ñ.jpg", { type: "image/jpeg" });
    await uploadDoseFile("deworming", PET, "d1", "photo", file);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/backend/v1/pets/p-1/dewormings/d1/photo");
    expect(init.method).toBe("PUT");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Filename"]).toBe(encodeURIComponent("pipeta ñ.jpg"));
    expect(headers["Content-Type"]).toBe("image/jpeg");
  });
});
