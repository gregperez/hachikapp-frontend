import { api, dataOf } from "@/lib/api";
import { deviceLabel, formatChileDateTime } from "@/lib/tags";
import type { ApiEnvelope, AppNotification, CursorPage } from "@/lib/types";

const MESSAGE_PREVIEW_LENGTH = 140;

export async function listNotifications(cursor?: string, limit = 20): Promise<CursorPage<AppNotification>> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set("cursor", cursor);
  return dataOf(await api<ApiEnvelope<CursorPage<AppNotification>>>(`v1/notifications?${query.toString()}`));
}

export async function unreadCount(): Promise<number> {
  const envelope = await api<ApiEnvelope<{ count: number }>>("v1/notifications/unread-count");
  return dataOf(envelope).count;
}

export async function markRead(id: string): Promise<void> {
  await api<unknown>(`v1/notifications/${encodeURIComponent(id)}/read`, { method: "POST" });
}

/** Returns how many notifications were marked as read. */
export async function markAllRead(): Promise<number> {
  const envelope = await api<ApiEnvelope<{ updated: number }>>("v1/notifications/read-all", { method: "POST" });
  return dataOf(envelope).updated;
}

const longDate = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "2026-11-05" as "5 de noviembre de 2026". */
function formatLongDate(day: string | undefined): string {
  const parsed = day ? new Date(`${day}T00:00:00Z`) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? longDate.format(parsed) : "—";
}

export function notificationHref(n: AppNotification): string {
  const base = `/dashboard/pets/${n.petId}`;
  if (n.kind.startsWith("vaccine_")) return `${base}#vacunas`;
  if (n.kind.startsWith("deworming_")) return `${base}#desparasitantes`;
  if (n.kind === "access_requested") return `${base}#accesos`;
  if (n.kind === "walker_comment") return `${base}#comentarios`;
  if (n.kind === "access_decided") return n.payload.decision === "invited" ? "/dashboard/paseos" : "/dashboard/pacientes";
  return base;
}

function preview(text: string): string {
  return text.length > MESSAGE_PREVIEW_LENGTH ? `${text.slice(0, MESSAGE_PREVIEW_LENGTH)}…` : text;
}

export function notificationText(n: AppNotification): { title: string; body: string } {
  const { petName, scannedAt, device, message, vaccineName, productName, dueOn, vetName, clinic, decision, walkerName, comment } = n.payload;
  switch (n.kind) {
    case "tag_scanned":
      return {
        title: `Escanearon la placa de ${petName}`,
        body: device ? `${formatChileDateTime(scannedAt)} · ${deviceLabel(device)}` : formatChileDateTime(scannedAt),
      };
    case "finder_message": {
      return { title: `${petName}: te dejaron un mensaje`, body: preview(message?.body ?? "") };
    }
    case "location_shared":
      return { title: `${petName}: compartieron su ubicación`, body: "Toca para ver en el mapa" };
    case "vaccine_due_soon":
      return { title: `${petName}: en 7 días le toca la vacuna ${vaccineName}`, body: `Próxima dosis: ${formatLongDate(dueOn)}` };
    case "vaccine_due":
      return { title: `${petName}: hoy le toca la vacuna ${vaccineName}`, body: `Próxima dosis: ${formatLongDate(dueOn)}` };
    case "vaccine_overdue":
      return { title: `${petName}: la vacuna ${vaccineName} está pendiente`, body: `Próxima dosis: ${formatLongDate(dueOn)}` };
    case "deworming_due_soon":
      return { title: `${petName}: en 7 días le toca desparasitar (${productName})`, body: `Próxima aplicación: ${formatLongDate(dueOn)}` };
    case "deworming_due":
      return { title: `${petName}: hoy le toca desparasitar (${productName})`, body: `Próxima aplicación: ${formatLongDate(dueOn)}` };
    case "deworming_overdue":
      return { title: `${petName}: la desparasitación (${productName}) está pendiente`, body: `Próxima aplicación: ${formatLongDate(dueOn)}` };
    case "access_requested":
      return { title: `${vetName || "Un veterinario"} pidió acceso a la ficha de ${petName}`, body: clinic ?? "Toca para aprobar o rechazar" };
    case "access_decided":
      if (decision === "invited") return { title: `Te invitaron a pasear a ${petName}`, body: "Ya puedes ver su ficha en Mis paseos" };
      if (decision === "approved") return { title: `${petName}: el dueño aprobó tu acceso`, body: "Ya puedes ver su ficha en Mis pacientes" };
      return { title: `${petName}: el dueño rechazó tu solicitud de acceso`, body: "Puedes volver a solicitarlo pasados 30 días" };
    case "walker_comment":
      return { title: `${walkerName || "Un paseador"} dejó un comentario sobre ${petName}`, body: preview(comment ?? "") };
    case "phone_revealed":
      return { title: `${petName}: alguien vio tu número`, body: `Quien encontró a ${petName} pidió tu teléfono` };
  }
}

/** Badge text for the bell: empty when nothing is unread, capped at 99+. */
export function formatUnread(count: number): string {
  if (count <= 0) return "";
  return count > 99 ? "99+" : String(count);
}

export function mapsUrl(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}
