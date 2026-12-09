import type { Metadata } from "next";
import { BrandMark } from "@/components/brand-mark";

/**
 * Metadata for a public account page. Links to these pages can carry a token:
 * keep them out of Referer headers and search indexes.
 */
export function publicAccountMetadata(title: string): Metadata {
  return {
    title: `${title} · Hachikapp`,
    referrer: "no-referrer",
    robots: { index: false, follow: false },
  };
}

/** Public chrome for account pages reached from an email or the login: no session, no dashboard. */
export function PublicShell({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="public-page">
      <header className="public-header">
        <BrandMark name="Hachikapp" />
      </header>
      <main className="public-main">{children}</main>
    </div>
  );
}
