import type { Metadata } from "next";
import { BrandMark } from "@/components/brand-mark";

export const metadata: Metadata = {
  title: "Crear cuenta · Hachikapp",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

/** Public chrome for self-registration: no session, no dashboard. */
export default function SignupLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="public-page">
      <header className="public-header">
        <BrandMark name="Hachikapp" />
      </header>
      <main className="public-main">{children}</main>
    </div>
  );
}
