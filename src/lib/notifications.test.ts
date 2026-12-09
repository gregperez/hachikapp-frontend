import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatUnread,
  listNotifications,
  mapsUrl,
  markAllRead,
  markRead,
  notificationHref,
  notificationText,
  unreadCount,
} from "@/lib/notifications";
import { formatChileDateTime } from "@/lib/tags";
import type { AppNotification } from "@/lib/types";

function envelope<T>(data: T) {
  return { status: 200, message: "Ok", data };
}

function stubFetch(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function notification(kind: AppNotification["kind"], payload: Partial<AppNotification["payload"]> = {}): AppNotification {
  return {
    id: "n1",
    kind,
    petId: "p1",
    tagId: "t1",
    payload: { petName: "Hachi", tagCode: "K7M2Q9XR41", scannedAt: "2026-10-20T15:30:00Z", ...payload },
    createdAt: "2026-10-20T15:30:00Z",
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("notificationText", () => {
  it("describes a scan with date and device", () => {
    const text = notificationText(notification("tag_scanned", { device: "ios" }));
    expect(text.title).toBe("Escanearon la placa de Hachi");
    expect(text.body).toBe(`${formatChileDateTime("2026-10-20T15:30:00Z")} · iPhone o iPad`);
  });

  it("omits the device when absent", () => {
    expect(notificationText(notification("tag_scanned")).body).toBe(formatChileDateTime("2026-10-20T15:30:00Z"));
  });

  it("shows the finder message and truncates it past 140 characters", () => {
    const short = notificationText(notification("finder_message", { message: { body: "La tengo yo" } }));
    expect(short.title).toBe("Hachi: te dejaron un mensaje");
    expect(short.body).toBe("La tengo yo");
    const long = notificationText(notification("finder_message", { message: { body: "a".repeat(200) } }));
    expect(long.body).toBe(`${"a".repeat(140)}…`);
    const exact = notificationText(notification("finder_message", { message: { body: "b".repeat(140) } }));
    expect(exact.body).toBe("b".repeat(140));
  });

  it("handles location shared and phone revealed", () => {
    expect(notificationText(notification("location_shared"))).toEqual({
      title: "Hachi: compartieron su ubicación",
      body: "Toca para ver en el mapa",
    });
    expect(notificationText(notification("phone_revealed"))).toEqual({
      title: "Hachi: alguien vio tu número",
      body: "Quien encontró a Hachi pidió tu teléfono",
    });
  });
});

describe("formatUnread", () => {
  it("hides zero, shows the count and caps at 99+", () => {
    expect(formatUnread(0)).toBe("");
    expect(formatUnread(1)).toBe("1");
    expect(formatUnread(99)).toBe("99");
    expect(formatUnread(100)).toBe("99+");
    expect(formatUnread(150)).toBe("99+");
  });
});

describe("mapsUrl", () => {
  it("builds a Google Maps link with six decimals", () => {
    expect(mapsUrl(-33.4489, -70.6693)).toBe("https://maps.google.com/?q=-33.448900,-70.669300");
  });
});

describe("notification client", () => {
  it("lists notifications with the default limit", async () => {
    const page = { data: [notification("tag_scanned")], limit: 20, hasNext: true, nextCursor: "CUR1" };
    const fetchMock = stubFetch(200, envelope(page));
    await expect(listNotifications()).resolves.toEqual(page);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/backend/v1/notifications?limit=20");
  });

  it("passes cursor and limit", async () => {
    const fetchMock = stubFetch(200, envelope({ data: [], limit: 5, hasNext: false }));
    await listNotifications("abc==", 5);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/backend/v1/notifications?limit=5&cursor=abc%3D%3D");
  });

  it("reads the unread count", async () => {
    const fetchMock = stubFetch(200, envelope({ count: 7 }));
    await expect(unreadCount()).resolves.toBe(7);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/backend/v1/notifications/unread-count");
  });

  it("marks one notification as read", async () => {
    const fetchMock = stubFetch(204, null);
    await expect(markRead("n 1")).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/backend/v1/notifications/n%201/read");
    expect(init.method).toBe("POST");
  });

  it("marks all as read and returns the updated count", async () => {
    const fetchMock = stubFetch(200, envelope({ updated: 3 }));
    await expect(markAllRead()).resolves.toBe(3);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/backend/v1/notifications/read-all");
    expect(init.method).toBe("POST");
  });
});

describe("vaccine notifications", () => {
  const vaccinePayload = { petName: "Hachi", vaccineName: "Antirrábica", dueOn: "2026-11-05", appliedOn: "2025-11-05" };
  const vaccineNotification = (kind: AppNotification["kind"]): AppNotification => ({
    id: "n2", kind, petId: "pet-1", vaccineId: "v1", payload: vaccinePayload, createdAt: "2026-10-29T12:00:00Z",
  });

  it("uses the email subjects as titles and the long date as body", () => {
    expect(notificationText(vaccineNotification("vaccine_due_soon"))).toEqual({
      title: "Hachi: en 7 días le toca la vacuna Antirrábica",
      body: "Próxima dosis: 5 de noviembre de 2026",
    });
    expect(notificationText(vaccineNotification("vaccine_due")).title).toBe("Hachi: hoy le toca la vacuna Antirrábica");
    expect(notificationText(vaccineNotification("vaccine_overdue")).title).toBe("Hachi: la vacuna Antirrábica está pendiente");
  });

  it("links vaccine notifications to the vaccines section and the rest to the pet", () => {
    expect(notificationHref(vaccineNotification("vaccine_due_soon"))).toBe("/dashboard/pets/pet-1#vacunas");
    expect(notificationHref(vaccineNotification("vaccine_overdue"))).toBe("/dashboard/pets/pet-1#vacunas");
    expect(notificationHref(notification("tag_scanned"))).toBe(`/dashboard/pets/${notification("tag_scanned").petId}`);
  });
});

describe("deworming notifications", () => {
  const payload = { petName: "Hachi", productName: "Collar antipulgas y garrapatas", dueOn: "2026-12-16", appliedOn: "2026-06-16" };
  const dewormingNotification = (kind: AppNotification["kind"]): AppNotification => ({
    id: "n4", kind, petId: "pet-1", vaccineId: "d1", payload, createdAt: "2026-12-09T12:00:00Z",
  });

  it("uses the email subjects as titles and the long date as body", () => {
    expect(notificationText(dewormingNotification("deworming_due_soon"))).toEqual({
      title: "Hachi: en 7 días le toca desparasitar (Collar antipulgas y garrapatas)",
      body: "Próxima aplicación: 16 de diciembre de 2026",
    });
    expect(notificationText(dewormingNotification("deworming_due"))).toEqual({
      title: "Hachi: hoy le toca desparasitar (Collar antipulgas y garrapatas)",
      body: "Próxima aplicación: 16 de diciembre de 2026",
    });
    expect(notificationText(dewormingNotification("deworming_overdue"))).toEqual({
      title: "Hachi: la desparasitación (Collar antipulgas y garrapatas) está pendiente",
      body: "Próxima aplicación: 16 de diciembre de 2026",
    });
  });

  it("links deworming notifications to the dewormings section", () => {
    expect(notificationHref(dewormingNotification("deworming_due_soon"))).toBe("/dashboard/pets/pet-1#desparasitantes");
    expect(notificationHref(dewormingNotification("deworming_due"))).toBe("/dashboard/pets/pet-1#desparasitantes");
    expect(notificationHref(dewormingNotification("deworming_overdue"))).toBe("/dashboard/pets/pet-1#desparasitantes");
  });
});

describe("access and walker notifications", () => {
  const make = (kind: AppNotification["kind"], payload: Partial<AppNotification["payload"]>): AppNotification => ({
    id: "n3", kind, petId: "pet-1", payload: { petName: "Hachi", ...payload }, createdAt: "2026-12-08T12:00:00Z",
  });

  it("describes an access request and links to the pet's access section", () => {
    const n = make("access_requested", { vetName: "Dra. Soto", clinic: "Clínica Sur" });
    expect(notificationText(n)).toEqual({ title: "Dra. Soto pidió acceso a la ficha de Hachi", body: "Clínica Sur" });
    expect(notificationHref(n)).toBe("/dashboard/pets/pet-1#accesos");
  });

  it("describes each access decision", () => {
    const decided = (decision: string, extra: Partial<AppNotification["payload"]> = {}) =>
      notificationText(make("access_decided", { decision: decision as never, ...extra }));
    expect(decided("approved", { vetName: "Dra. Soto" }).title).toBe("Hachi: el dueño aprobó tu acceso");
    expect(decided("rejected").title).toBe("Hachi: el dueño rechazó tu solicitud de acceso");
    expect(decided("invited").title).toBe("Te invitaron a pasear a Hachi");
  });

  it("links access decisions to the role's own area", () => {
    expect(notificationHref(make("access_decided", { decision: "invited" }))).toBe("/dashboard/paseos");
    expect(notificationHref(make("access_decided", { decision: "approved" }))).toBe("/dashboard/pacientes");
    expect(notificationHref(make("access_decided", { decision: "rejected" }))).toBe("/dashboard/pacientes");
  });

  it("shows the walker comment, truncated, and links to the pet", () => {
    const n = make("walker_comment", { walkerName: "Walter", comment: "x".repeat(200) });
    const text = notificationText(n);
    expect(text.title).toBe("Walter dejó un comentario sobre Hachi");
    expect(text.body).toBe(`${"x".repeat(140)}…`);
    expect(notificationHref(n)).toBe("/dashboard/pets/pet-1#comentarios");
  });
});
