import type { Metadata } from "next";
import { BrandMark } from "@/components/brand-mark";

// The page URL carries the invitation token: keep it out of Referer headers and search indexes.
export const metadata: Metadata = {
  title: "Activa tu cuenta · Hachikapp",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

/** Public chrome for the walker invitation: no session, no dashboard. */
export default function InvitationLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="public-page">
      <header className="public-header">
        <BrandMark name="Hachikapp" />
      </header>
      <main className="public-main">{children}</main>
    </div>
  );
}
