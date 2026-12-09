import { PublicShell, publicAccountMetadata } from "@/components/public-shell";

export const metadata = publicAccountMetadata("Crear cuenta");

/** Public chrome for self-registration: no session, no dashboard. */
export default function SignupLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <PublicShell>{children}</PublicShell>;
}
