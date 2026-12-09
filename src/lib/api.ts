import type { ApiEnvelope, ApiProblem } from "@/lib/types";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public problem?: ApiProblem,
    /** Backend path of the failed request (e.g. "v1/pets/{id}/vaccines/{vid}"), when known. */
    public path?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const backendPath = path.replace(/^\//, "");
  const response = await fetch(`/api/backend/${backendPath}`, {
    ...init,
    headers: {
      // A FormData body (attachment uploads) gets its multipart type and boundary from the browser.
      ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });

  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const problem = (body ?? {}) as ApiProblem;
    throw new ApiError(
      problem.detail || problem.title || "No pudimos completar la solicitud.",
      response.status,
      problem,
      backendPath,
    );
  }

  return body as T;
}

export function dataOf<T>(envelope: ApiEnvelope<T>): T {
  return envelope.data;
}

const VACCINE_ROUTE = /^v1\/pets\/[^/]+\/vaccines(?:[/?]|$)/;
const DEWORMING_ROUTE = /^v1\/pets\/[^/]+\/dewormings(?:[/?]|$)/;
const CONSULTATION_ROUTE = /^v1\/(?:shared\/)?pets\/[^/]+\/consultations(?:[/?]|$)/;

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.problem?.code === "VALIDATION_ERROR" && /password/i.test(error.problem.detail || "")) {
      return "La contraseña no cumple la política vigente. Revisa los requisitos indicados.";
    }
    if (error.problem?.code === "VACCINE_LOCKED") return "Esta dosis fue registrada por un veterinario y no se puede modificar.";
    if (error.problem?.code === "CONSULTATION_LOCKED") return "Esta consulta fue registrada por un veterinario y no se puede modificar.";
    const translations: Record<string, string> = {
      "Invalid credentials": "Las credenciales no son válidas.",
      "You do not have permission to perform this action": "No tienes permiso para realizar esta acción.",
      "The resource already exists or conflicts with current state": "El recurso ya existe o entra en conflicto con el estado actual.",
      "The settings were updated by someone else": "La configuración fue actualizada por otra persona.",
      "Another pet of this account already uses this chip number": "Ya registraste otra mascota con ese número de chip. Revisa los dígitos.",
      "The pet limit for this account was reached": "Llegaste al máximo de mascotas para esta cuenta.",
      "The pet was updated by someone else": "La ficha cambió mientras la editabas. Recárgala para ver la versión más reciente.",
      "The photo must be a JPEG or PNG image up to 1 MiB and 2048 px per side": "La foto debe ser JPEG o PNG, pesar menos de 1 MB y medir hasta 2048 px por lado.",
      "Pet contains invalid fields": "Revisa los datos marcados en el formulario.",
      "This tag is already linked": "Esta placa ya está vinculada",
      "The pet already has 5 active tags": "Tu mascota ya tiene 5 placas activas",
      "Tag not found": "No encontramos esta placa",
      "The pet already has 200 vaccine records": "Esta mascota ya tiene 200 registros de vacunas.",
      "The vaccine was updated by someone else": "Alguien más actualizó esta vacuna. Recarga para ver los cambios.",
      "The pet already has 200 deworming records": "Esta mascota ya tiene 200 registros de desparasitantes.",
      "The deworming was updated by someone else": "Alguien más actualizó este desparasitante. Recarga para ver los cambios.",
      "Deworming contains invalid fields": "Revisa los datos marcados en el formulario.",
      "The file must be a PDF, JPEG or PNG": "El archivo debe ser PDF, JPEG o PNG.",
      "The photo must be a JPEG or PNG": "La foto debe ser JPEG o PNG.",
      "The file is too large": "El archivo es demasiado grande.",
      "The pet already has 500 consultations": "Esta mascota ya tiene 500 consultas registradas.",
      "The consultation already has 10 attachments": "La consulta ya tiene 10 archivos adjuntos.",
      "The consultation was updated by someone else": "Alguien más actualizó esta consulta. Recarga para ver los cambios.",
      "Consultation contains invalid fields": "Revisa los datos marcados en el formulario.",
      "The file must be a JPEG, PNG or PDF": "El archivo debe ser JPEG, PNG o PDF.",
      "History query contains invalid fields": "No pudimos cargar más entradas del historial. Recarga la página.",
      "Location already shared": "Ya compartiste tu ubicación",
      "The requested resource was not found": "No encontramos lo que buscabas.",
    };
    // The backend answers a missing or foreign vaccine, deworming or consultation with the generic 404 detail, so tell it apart by route.
    if (error.status === 404 && error.message === "The requested resource was not found" && VACCINE_ROUTE.test(error.path || "")) {
      return "No encontramos esta vacuna";
    }
    if (error.status === 404 && error.message === "The requested resource was not found" && DEWORMING_ROUTE.test(error.path || "")) {
      return "No encontramos este desparasitante";
    }
    if (error.status === 404 && error.message === "The requested resource was not found" && CONSULTATION_ROUTE.test(error.path || "")) {
      return "No encontramos esta consulta";
    }
    if (translations[error.message]) return translations[error.message];
    if (error.status === 413) return "El archivo es demasiado grande.";
    if (error.status === 429) return "Hiciste muchos intentos. Espera un momento e intenta de nuevo.";
  }
  return error instanceof Error ? error.message : "Ocurrió un error inesperado.";
}
