import { PublicShell, publicAccountMetadata } from "@/components/public-shell";

export const metadata = publicAccountMetadata("Activa tu cuenta");

export default function VerifyEmailLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <PublicShell>{children}</PublicShell>;
}
