import { afterEach, describe, expect, it, vi } from "vitest";
import {
  acceptInvitation,
  createSharedVaccine,
  decideAccess,
  deleteSharedVaccine,
  getSharedPet,
  inviteWalker,
  listAccess,
  listComments,
  listShared,
  listSharedVaccines,
  postComment,
  requestByChip,
  requestByTag,
  revokeAccess,
  setVerification,
  updateSharedVaccine,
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
