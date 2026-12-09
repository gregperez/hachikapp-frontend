import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clientIpFrom, forwardedContentType, uploadFilenameHeader, proxyResponseHeaders, scanTokenHeader, isOwnSessionsPath, sessionRefreshHeader, shouldClearCookiesAfterRevoke } from "@/lib/session-proxy";

describe("session proxy helpers", () => {
  it("matches own session collection and item paths", () => {
    expect(isOwnSessionsPath("v1/users/me/sessions")).toBe(true);
    expect(isOwnSessionsPath("v1/users/me/sessions/family-1")).toBe(true);
    expect(isOwnSessionsPath("v1/users/me")).toBe(false);
    expect(isOwnSessionsPath("v1/auth/logout")).toBe(false);
  });

  it("forwards the refresh cookie only when a token is present", () => {
    expect(sessionRefreshHeader(undefined)).toBeUndefined();
    expect(sessionRefreshHeader("  ")).toBeUndefined();
    expect(sessionRefreshHeader("refresh.jwt")).toEqual({ "X-Refresh-Token": "refresh.jwt" });
  });

  it("clears cookies only when the current family was revoked", () => {
    expect(shouldClearCookiesAfterRevoke({ data: { revokedCurrent: true } })).toBe(true);
    expect(shouldClearCookiesAfterRevoke({ data: { revokedCurrent: false } })).toBe(false);
    expect(shouldClearCookiesAfterRevoke({})).toBe(false);
  });

  it("forwards only image content types for binary uploads", () => {
    expect(forwardedContentType("image/jpeg")).toEqual({ "Content-Type": "image/jpeg" });
    expect(forwardedContentType("image/png")).toEqual({ "Content-Type": "image/png" });
    expect(forwardedContentType("image/webp")).toBeUndefined();
    expect(forwardedContentType("application/json")).toBeUndefined();
    expect(forwardedContentType("image/svg+xml")).toBeUndefined();
    expect(forwardedContentType(null)).toBeUndefined();
  });
});

describe("clientIpFrom", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.CLIENT_IP_HEADER;
    delete process.env.CLIENT_IP_HEADER;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.CLIENT_IP_HEADER;
    else process.env.CLIENT_IP_HEADER = saved;
  });

  it("defaults to the last x-forwarded-for entry, trimmed", () => {
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "203.0.113.5" }))).toBe("203.0.113.5");
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2 ,  203.0.113.5 " }))).toBe("203.0.113.5");
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.5" }), "X-Forwarded-For")).toBe("203.0.113.5");
  });

  it("ignores x-real-ip when it is not the configured header", () => {
    expect(clientIpFrom(new Headers({ "x-real-ip": "198.51.100.7", "x-forwarded-for": "1.1.1.1" }))).toBe("1.1.1.1");
    expect(clientIpFrom(new Headers({ "x-real-ip": "198.51.100.7" }))).toBeUndefined();
  });

  it("reads the header named in CLIENT_IP_HEADER", () => {
    process.env.CLIENT_IP_HEADER = "x-real-ip";
    expect(clientIpFrom(new Headers({ "x-real-ip": " 198.51.100.7 ", "x-forwarded-for": "1.1.1.1" }))).toBe("198.51.100.7");
  });

  it("reads an explicit x-real-ip header without falling back", () => {
    expect(clientIpFrom(new Headers({ "x-real-ip": "198.51.100.7", "x-forwarded-for": "1.1.1.1" }), "x-real-ip")).toBe("198.51.100.7");
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "1.1.1.1" }), "x-real-ip")).toBeUndefined();
  });

  it("reads cf-connecting-ip verbatim, first token if comma-separated", () => {
    expect(clientIpFrom(new Headers({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1" }), "cf-connecting-ip")).toBe("203.0.113.9");
    expect(clientIpFrom(new Headers({ "cf-connecting-ip": " 203.0.113.9 , 5.5.5.5" }), "cf-connecting-ip")).toBe("203.0.113.9");
  });

  it("returns undefined when missing or empty", () => {
    expect(clientIpFrom(new Headers())).toBeUndefined();
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "  " }))).toBeUndefined();
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "1.1.1.1, " }))).toBeUndefined();
    expect(clientIpFrom(new Headers({ "x-real-ip": " " }), "x-real-ip")).toBeUndefined();
  });
});

describe("scanTokenHeader", () => {
  it("forwards the token only for public scan paths", () => {
    expect(scanTokenHeader("v1/public/scans/s1/contact", "tok")).toEqual({ "X-Scan-Token": "tok" });
    expect(scanTokenHeader("v1/pets", "tok")).toBeUndefined();
    expect(scanTokenHeader("v1/public/tags/ABC/scans", "tok")).toBeUndefined();
    expect(scanTokenHeader("v1/public/scans/s1/contact", null)).toBeUndefined();
    expect(scanTokenHeader("v1/public/scans/s1/contact", "  ")).toBeUndefined();
  });
});

describe("proxyResponseHeaders", () => {
  it("keeps JSON responses as they were: content type only", () => {
    expect(proxyResponseHeaders("application/json", null)).toEqual({ "Content-Type": "application/json" });
    expect(proxyResponseHeaders("application/problem+json", "no-store")).toEqual({ "Content-Type": "application/problem+json" });
  });

  it("marks non-JSON responses private, no-store unless upstream set a policy", () => {
    expect(proxyResponseHeaders("text/csv; charset=utf-8", null)).toEqual({
      "Content-Type": "text/csv; charset=utf-8",
      "Cache-Control": "private, no-store",
    });
    expect(proxyResponseHeaders("text/csv", "no-cache")).toEqual({ "Content-Type": "text/csv", "Cache-Control": "no-cache" });
  });

  it("keeps image caching and adds nosniff", () => {
    expect(proxyResponseHeaders("image/jpeg", "private, max-age=300")).toEqual({
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    });
    expect(proxyResponseHeaders("image/png", null)).toEqual({
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
  });
});

describe("uploadFilenameHeader", () => {
  it("forwards X-Filename only for vaccine photo and certificate PUTs", () => {
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/vaccines/v1/photo", "a.png")).toEqual({ "X-Filename": "a.png" });
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/vaccines/v1/certificate", "cert%20ni%C3%B1o.pdf")).toEqual({ "X-Filename": "cert%20ni%C3%B1o.pdf" });
  });

  it("ignores other methods, paths and empty values", () => {
    expect(uploadFilenameHeader("POST", "v1/pets/p1/vaccines/v1/photo", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("GET", "v1/pets/p1/vaccines/v1/photo", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/photo", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/vaccines/v1", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/vaccines/v1/photo/extra", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/vaccines/v1/photo", null)).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/vaccines/v1/photo", "  ")).toBeUndefined();
  });
});

describe("forwardedContentType for certificates", () => {
  it("accepts PDF only on the certificate upload path", () => {
    expect(forwardedContentType("application/pdf", "v1/pets/p1/vaccines/v1/certificate")).toEqual({ "Content-Type": "application/pdf" });
    expect(forwardedContentType("application/pdf", "v1/pets/p1/vaccines/v1/photo")).toBeUndefined();
    expect(forwardedContentType("application/pdf")).toBeUndefined();
    expect(forwardedContentType("image/png", "v1/pets/p1/vaccines/v1/certificate")).toEqual({ "Content-Type": "image/png" });
  });
});

describe("vet uploads on the shared vaccine routes", () => {
  it("forwards X-Filename on shared photo and certificate PUTs", () => {
    expect(uploadFilenameHeader("PUT", "v1/shared/pets/p1/vaccines/v1/photo", "a.png")).toEqual({ "X-Filename": "a.png" });
    expect(uploadFilenameHeader("PUT", "v1/shared/pets/p1/vaccines/v1/certificate", "cert.pdf")).toEqual({ "X-Filename": "cert.pdf" });
    expect(uploadFilenameHeader("POST", "v1/shared/pets/p1/vaccines/v1/photo", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/shared/pets/p1/vaccines/v1", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/other/pets/p1/vaccines/v1/photo", "a.png")).toBeUndefined();
  });

  it("forwards a PDF content type on the shared certificate only", () => {
    expect(forwardedContentType("application/pdf", "v1/shared/pets/p1/vaccines/v1/certificate")).toEqual({ "Content-Type": "application/pdf" });
    expect(forwardedContentType("application/pdf", "v1/shared/pets/p1/vaccines/v1/photo")).toBeUndefined();
    expect(forwardedContentType("image/jpeg", "v1/shared/pets/p1/vaccines/v1/photo")).toEqual({ "Content-Type": "image/jpeg" });
  });

  it("keeps the owner paths unchanged", () => {
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/vaccines/v1/certificate", "cert.pdf")).toEqual({ "X-Filename": "cert.pdf" });
    expect(forwardedContentType("application/pdf", "v1/pets/p1/vaccines/v1/certificate")).toEqual({ "Content-Type": "application/pdf" });
    expect(forwardedContentType("application/pdf", "v1/pets/p1/vaccines/v1/photo")).toBeUndefined();
  });
});

describe("deworming photo uploads", () => {
  it("forwards X-Filename on owner and shared deworming photo PUTs", () => {
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/dewormings/d1/photo", "a.png")).toEqual({ "X-Filename": "a.png" });
    expect(uploadFilenameHeader("PUT", "v1/shared/pets/p1/dewormings/d1/photo", "a.png")).toEqual({ "X-Filename": "a.png" });
    expect(uploadFilenameHeader("POST", "v1/pets/p1/dewormings/d1/photo", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/dewormings/d1", "a.png")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/dewormings/d1/photo/extra", "a.png")).toBeUndefined();
  });

  it("has no certificate: never forwards a PDF or its name", () => {
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/dewormings/d1/certificate", "c.pdf")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/shared/pets/p1/dewormings/d1/certificate", "c.pdf")).toBeUndefined();
    expect(forwardedContentType("application/pdf", "v1/pets/p1/dewormings/d1/certificate")).toBeUndefined();
    expect(forwardedContentType("application/pdf", "v1/pets/p1/dewormings/d1/photo")).toBeUndefined();
    expect(forwardedContentType("image/png", "v1/pets/p1/dewormings/d1/photo")).toEqual({ "Content-Type": "image/png" });
  });
});

describe("consultation attachment uploads", () => {
  const multipart = "multipart/form-data; boundary=----hachik123";

  it("forwards the multipart content type, with its boundary, on owner and shared attachment uploads", () => {
    expect(forwardedContentType(multipart, "v1/pets/p1/consultations/c1/attachments")).toEqual({ "Content-Type": multipart });
    expect(forwardedContentType(multipart, "v1/shared/pets/p1/consultations/c1/attachments")).toEqual({ "Content-Type": multipart });
  });

  it("never forwards multipart anywhere else", () => {
    expect(forwardedContentType(multipart)).toBeUndefined();
    expect(forwardedContentType(multipart, "v1/pets/p1/consultations/c1")).toBeUndefined();
    expect(forwardedContentType(multipart, "v1/pets/p1/consultations/c1/attachments/a1")).toBeUndefined();
    expect(forwardedContentType(multipart, "v1/pets/p1/vaccines/v1/certificate")).toBeUndefined();
    expect(forwardedContentType(multipart, "v1/pets/p1/photo")).toBeUndefined();
    expect(forwardedContentType("multipart/mixed; boundary=x", "v1/pets/p1/consultations/c1/attachments")).toBeUndefined();
  });

  it("leaves vaccine and deworming uploads as they were", () => {
    expect(forwardedContentType("application/pdf", "v1/pets/p1/vaccines/v1/certificate")).toEqual({ "Content-Type": "application/pdf" });
    expect(forwardedContentType("application/pdf", "v1/pets/p1/consultations/c1/attachments")).toBeUndefined();
    expect(uploadFilenameHeader("PUT", "v1/pets/p1/vaccines/v1/photo", "a.png")).toEqual({ "X-Filename": "a.png" });
  });
});

describe("proxyResponseHeaders with Content-Disposition", () => {
  it("passes the upstream disposition through for non-JSON responses, with nosniff", () => {
    expect(proxyResponseHeaders("application/pdf", "private, no-store", 'attachment; filename="c.pdf"')).toEqual({
      "Content-Type": "application/pdf",
      "Cache-Control": "private, no-store",
      "Content-Disposition": 'attachment; filename="c.pdf"',
      "X-Content-Type-Options": "nosniff",
    });
  });

  it("never adds it to JSON responses or when absent", () => {
    expect(proxyResponseHeaders("application/json", null, "attachment")).toEqual({ "Content-Type": "application/json" });
    expect(proxyResponseHeaders("text/calendar", null, null)).toEqual({ "Content-Type": "text/calendar", "Cache-Control": "private, no-store" });
  });
});
