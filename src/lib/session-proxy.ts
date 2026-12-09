export function isOwnSessionsPath(apiPath: string): boolean {
  return apiPath === "v1/users/me/sessions" || apiPath.startsWith("v1/users/me/sessions/");
}

export function sessionRefreshHeader(refreshToken?: string): Record<string, string> | undefined {
  const token = refreshToken?.trim();
  if (!token) {
    return undefined;
  }
  return { "X-Refresh-Token": token };
}

export function shouldClearCookiesAfterRevoke(payload: { data?: { revokedCurrent?: boolean } } | null | undefined): boolean {
  return payload?.data?.revokedCurrent === true;
}

/**
 * Client IP for the backend rate limiter, read only from the header the
 * deployment's proxy sets or overwrites (CLIENT_IP_HEADER). Unset or
 * "x-forwarded-for": the last x-forwarded-for entry, i.e. the hop added by
 * the nearest proxy. Any other name (x-real-ip, cf-connecting-ip, ...): that
 * header verbatim, first token if comma-separated. Never falls back to a
 * different header, so a client cannot pick its own IP through one.
 */
export function clientIpFrom(headers: Headers, headerName: string | undefined = process.env.CLIENT_IP_HEADER): string | undefined {
  const name = headerName?.trim().toLowerCase() || "x-forwarded-for";
  const value = headers.get(name);
  if (!value) return undefined;
  const parts = value.split(",");
  const picked = name === "x-forwarded-for" ? parts[parts.length - 1] : parts[0];
  return picked?.trim() || undefined;
}

/** The finder's scan token is forwarded only to the public scan endpoints. */
export function scanTokenHeader(apiPath: string, token: string | null | undefined): Record<string, string> | undefined {
  const value = token?.trim();
  if (!value || !apiPath.startsWith("v1/public/scans/")) return undefined;
  return { "X-Scan-Token": value };
}

/** Forwards non-JSON request bodies (e.g. image uploads, attachment multiparts) with their own content type. */
export function forwardedContentType(contentType: string | null, apiPath?: string): Record<string, string> | undefined {
  const value = contentType?.trim();
  if (!value || value.toLowerCase().includes("json")) return undefined;
  if (/^image\/(jpeg|png)$/i.test(value)) return { "Content-Type": value };
  // Vaccine certificates may also be PDFs, and only on their own upload route.
  const isCertificate = apiPath !== undefined && VACCINE_UPLOAD_PATH.test(apiPath) && apiPath.endsWith("/certificate");
  if (isCertificate && /^application\/pdf$/i.test(value)) return { "Content-Type": value };
  // Consultation attachments are one multipart file; the type keeps its boundary so the backend can read the parts.
  const isAttachment = apiPath !== undefined && ATTACHMENT_UPLOAD_PATH.test(apiPath);
  return isAttachment && /^multipart\/form-data\s*;\s*boundary=/i.test(value) ? { "Content-Type": value } : undefined;
}

/** Consultation attachment uploads (multipart field "file"), owner and vet routes. */
const ATTACHMENT_UPLOAD_PATH = /^v1\/(shared\/)?pets\/[^/]+\/consultations\/[^/]+\/attachments$/;

/** Vaccine file uploads: the owner route and the vet route under v1/shared/. */
const VACCINE_UPLOAD_PATH = /^v1\/(shared\/)?pets\/[^/]+\/vaccines\/[^/]+\/(photo|certificate)$/;
/** Deworming photo uploads (dewormings have no certificate), owner and vet routes. */
const DEWORMING_UPLOAD_PATH = /^v1\/(shared\/)?pets\/[^/]+\/dewormings\/[^/]+\/photo$/;

/** The original file name (URI-encoded by the client) is forwarded only on vaccine photo/certificate and deworming photo uploads. */
export function uploadFilenameHeader(method: string, apiPath: string, filename: string | null | undefined): Record<string, string> | undefined {
  const value = filename?.trim();
  if (!value || method !== "PUT" || !(VACCINE_UPLOAD_PATH.test(apiPath) || DEWORMING_UPLOAD_PATH.test(apiPath))) return undefined;
  return { "X-Filename": value };
}

/**
 * Headers the backend proxy sends back. JSON keeps only its content type.
 * Anything else (pet photos, the admin codes.csv) keeps the upstream
 * Cache-Control or gets "private, no-store"; images also get nosniff.
 * A download keeps the upstream Content-Disposition (and gets nosniff).
 */
export function proxyResponseHeaders(
  contentType: string,
  upstreamCacheControl: string | null,
  contentDisposition?: string | null,
): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": contentType };
  if (contentType.toLowerCase().includes("json")) return headers;
  headers["Cache-Control"] = upstreamCacheControl || "private, no-store";
  if (contentDisposition) {
    headers["Content-Disposition"] = contentDisposition;
    headers["X-Content-Type-Options"] = "nosniff";
  } else if (contentType.startsWith("image/")) {
    headers["X-Content-Type-Options"] = "nosniff";
  }
  return headers;
}
