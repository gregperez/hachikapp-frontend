import { afterEach, describe, expect, it, vi } from "vitest";
import {
  acceptInvitation,
  createSharedConsultation,
  createSharedDose,
  createSharedVaccine,
  decideAccess,
  deleteSharedAttachment,
  deleteSharedConsultation,
  deleteSharedDose,
  deleteSharedVaccine,
  getSharedPet,
  homeForNonOwner,
  inviteWalker,
  listAccess,
  listComments,
  listShared,
  listSharedHistory,
  listSharedDoses,
  listSharedVaccines,
  postComment,
  requestByChip,
  requestByTag,
  revokeAccess,
  setVerification,
  sharedAttachmentUrl,
  sharedDoseFileUrl,
  sharedVaccineFileUrl,
  updateSharedConsultation,
  updateSharedDose,
  updateSharedVaccine,
  uploadSharedAttachment,
  uploadSharedDoseFile,
  uploadSharedVaccineFile,
} from "@/lib/access";
import type { SharedVaccineInput } from "@/lib/types";

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const envelope = <T,>(data: T) => ({ status: 200, message: "Ok", data });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("owner access calls", () => {
  it("lists who has access to a pet", async () => {
    const rows = [{ id: "a1", kind: "vet", status: "pending", name: "Dra. Soto", verified: true, requestedAt: "2026-12-08T12:00:00Z" }];
    const fetchMock = stubFetch(200, envelope(rows));
    expect(await listAccess("p 1")).toEqual(rows);
    expect(fetchMock).toHaveBeenCalledWith("/api/backend/v1/pets/p%201/access", expect.anything());
  });

  it("approves and rejects through POST", async () => {
    const fetchMock = stubFetch(204, null);
    await decideAccess("a1", true);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/access/a1/approve", expect.objectContaining({ method: "POST" }));
    await decideAccess("a1", false);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/access/a1/reject", expect.objectContaining({ method: "POST" }));
  });

  it("revokes with DELETE", async () => {
    const fetchMock = stubFetch(204, null);
    await revokeAccess("a1");
    expect(fetchMock).toHaveBeenCalledWith("/api/backend/v1/access/a1", expect.objectContaining({ method: "DELETE" }));
  });

  it("invites a walker by email", async () => {
    const fetchMock = stubFetch(204, null);
    await inviteWalker("p1", "paseador@example.com");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/backend/v1/pets/p1/access/walkers",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ email: "paseador@example.com" }) }),
    );
  });

  it("lists walker comments", async () => {
    const comments = [{ id: "c1", walkerName: "Walter", body: "Todo bien", createdAt: "2026-12-08T15:04:05Z" }];
    const fetchMock = stubFetch(200, envelope(comments));
    expect(await listComments("p1")).toEqual(comments);
    expect(fetchMock).toHaveBeenCalledWith("/api/backend/v1/pets/p1/comments", expect.anything());
  });
});

describe("vet request calls", () => {
  it("requests by chip and returns the neutral ack message", async () => {
    const fetchMock = stubFetch(202, envelope({ message: "Si el chip existe, avisamos a sus dueños." }));
    expect(await requestByChip("900123456789012")).toBe("Si el chip existe, avisamos a sus dueños.");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/backend/v1/access/requests/by-chip",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ chip: "900123456789012" }) }),
    );
  });

  it("requests by tag code with the code field", async () => {
    const fetchMock = stubFetch(202, envelope({ message: "Solicitud enviada al dueño." }));
    expect(await requestByTag("K7M2Q9XR4P")).toBe("Solicitud enviada al dueño.");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/backend/v1/access/requests/by-tag",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ code: "K7M2Q9XR4P" }) }),
    );
  });
});

describe("shared pet calls", () => {
  it("lists shared pets and gets one", async () => {
    const list = [{ id: "p1", kind: "vet", name: "Luna", species: "dog" }];
    const fetchMock = stubFetch(200, envelope(list));
    expect(await listShared()).toEqual(list);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/shared/pets", expect.anything());
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => envelope(list[0]) });
    expect(await getSharedPet("p/1")).toEqual(list[0]);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/shared/pets/p%2F1", expect.anything());
  });

  it("posts a walker comment", async () => {
    const fetchMock = stubFetch(204, null);
    await postComment("p1", "Paseo tranquilo");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/backend/v1/shared/pets/p1/comments",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ body: "Paseo tranquilo" }) }),
    );
  });
});

describe("shared vaccine calls", () => {
  const input: SharedVaccineInput = { name: "Antirrábica", appliedOn: "2026-03-14", periodKind: "yearly" };

  it("lists, creates, updates and deletes through /v1/shared/pets", async () => {
    const fetchMock = stubFetch(200, envelope([]));
    await listSharedVaccines("p1");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/shared/pets/p1/vaccines", expect.anything());
    await createSharedVaccine("p1", input);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/shared/pets/p1/vaccines", expect.objectContaining({ method: "POST", body: JSON.stringify(input) }));
    await updateSharedVaccine("p1", "v1", { ...input, version: 2 });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/backend/v1/shared/pets/p1/vaccines/v1",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ ...input, version: 2 }) }),
    );
    await deleteSharedVaccine("p1", "v1");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/shared/pets/p1/vaccines/v1", expect.objectContaining({ method: "DELETE" }));
  });
});

describe("shared vaccine files", () => {
  it("uploads a file of a dose to the shared route with its name", async () => {
    const fetchMock = stubFetch(204, null);
    const file = new File(["%PDF"], "Certificado niño.pdf", { type: "application/pdf" });
    await uploadSharedVaccineFile("p 1", "v1", "certificate", file);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/backend/v1/shared/pets/p%201/vaccines/v1/certificate");
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(file);
    const headers = init.headers as Record<string, string>;
    expect(headers["X-Filename"]).toBe(encodeURIComponent("Certificado niño.pdf"));
    expect(headers["Content-Type"]).toBe("application/pdf");
  });

  it("builds the shared file URLs through the proxy", () => {
    expect(sharedVaccineFileUrl("p 1", "v/1", "photo")).toBe("/api/backend/v1/shared/pets/p%201/vaccines/v%2F1/photo");
    expect(sharedVaccineFileUrl("p1", "v1", "certificate")).toBe("/api/backend/v1/shared/pets/p1/vaccines/v1/certificate");
  });
});

describe("shared deworming calls", () => {
  const input: SharedVaccineInput = { name: "Collar antipulgas y garrapatas", appliedOn: "2026-12-01", periodKind: "months", periodValue: 6 };

  it("lists, creates, updates and deletes through /v1/shared/pets/{id}/dewormings", async () => {
    const fetchMock = stubFetch(200, envelope([]));
    await listSharedDoses("deworming", "p1");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/shared/pets/p1/dewormings", expect.anything());
    await createSharedDose("deworming", "p1", input);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/shared/pets/p1/dewormings", expect.objectContaining({ method: "POST", body: JSON.stringify(input) }));
    await updateSharedDose("deworming", "p1", "d1", { ...input, version: 2 });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/backend/v1/shared/pets/p1/dewormings/d1",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ ...input, version: 2 }) }),
    );
    await deleteSharedDose("deworming", "p1", "d1");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/backend/v1/shared/pets/p1/dewormings/d1", expect.objectContaining({ method: "DELETE" }));
  });

  it("uploads the photo and builds its URL on the shared deworming route", async () => {
    const fetchMock = stubFetch(204, null);
    const file = new File(["jpg"], "pipeta.jpg", { type: "image/jpeg" });
    await uploadSharedDoseFile("deworming", "p 1", "d1", "photo", file);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/backend/v1/shared/pets/p%201/dewormings/d1/photo");
    expect(init.method).toBe("PUT");
    expect(sharedDoseFileUrl("deworming", "p 1", "d/1", "photo")).toBe("/api/backend/v1/shared/pets/p%201/dewormings/d%2F1/photo");
    expect(sharedDoseFileUrl("vaccine", "p1", "v1", "certificate")).toBe("/api/backend/v1/shared/pets/p1/vaccines/v1/certificate");
  });
});

describe("shared medical history calls", () => {
  const base = "/api/backend/v1/shared/pets/p%201";

  it("reads the patient's history by pages", async () => {
    const page = { data: [], limit: 20, hasNext: false };
    const fetchMock = stubFetch(200, envelope(page));
    expect(await listSharedHistory("p 1")).toEqual(page);
    expect(fetchMock.mock.calls[0][0]).toBe(`${base}/history`);
    await listSharedHistory("p 1", "next/1");
    expect(fetchMock.mock.calls[1][0]).toBe(`${base}/history?cursor=next%2F1`);
  });

  it("creates, updates and deletes signed consultations through /v1/shared/pets", async () => {
    const input = { kind: "control" as const, occurredOn: "2026-12-01" };
    const fetchMock = stubFetch(201, envelope({ id: "c1" }));
    await createSharedConsultation("p 1", input);
    expect(fetchMock.mock.calls[0][0]).toBe(`${base}/consultations`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", body: JSON.stringify(input) });
    await updateSharedConsultation("p 1", "c1", { ...input, version: 3 });
    expect(fetchMock.mock.calls[1][0]).toBe(`${base}/consultations/c1`);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "PUT", body: JSON.stringify({ ...input, version: 3 }) });
    await deleteSharedConsultation("p 1", "c1");
    expect(fetchMock.mock.calls[2][0]).toBe(`${base}/consultations/c1`);
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: "DELETE" });
  });

  it("uploads and deletes attachments of a signed consultation and builds their url", async () => {
    const fetchMock = stubFetch(201, envelope({ id: "a1", filename: "ficha.jpg", contentType: "image/jpeg", createdAt: "" }));
    await uploadSharedAttachment("p 1", "c1", new File(["x"], "ficha.jpg", { type: "image/jpeg" }));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${base}/consultations/c1/attachments`);
    expect(init.method).toBe("POST");
    expect(((init.body as FormData).get("file") as File).name).toBe("ficha.jpg");
    await deleteSharedAttachment("p 1", "c1", "a1");
    expect(fetchMock.mock.calls[1][0]).toBe(`${base}/consultations/c1/attachments/a1`);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "DELETE" });
    expect(sharedAttachmentUrl("p 1", "c1", "a1")).toBe(`${base}/consultations/c1/attachments/a1`);
  });
});

describe("account calls", () => {
  it("accepts an invitation with token and password", async () => {
    const fetchMock = stubFetch(204, null);
    await acceptInvitation("tok", "Paseos-Largos-2026");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/backend/v1/invitations/accept",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ token: "tok", password: "Paseos-Largos-2026" }) }),
    );
  });

  it("sets the verification of a vet", async () => {
    const fetchMock = stubFetch(200, envelope(null));
    await setVerification("u1", true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/backend/v1/users/u1/verification",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ verified: true }) }),
    );
  });
});

describe("homeForNonOwner", () => {
  it("maps vets and walkers to their home and owners (or no type) to null", () => {
    expect(homeForNonOwner("vet")).toBe("/dashboard/pacientes");
    expect(homeForNonOwner("walker")).toBe("/dashboard/paseos");
    expect(homeForNonOwner("owner")).toBeNull();
    expect(homeForNonOwner(undefined)).toBeNull();
  });
});
