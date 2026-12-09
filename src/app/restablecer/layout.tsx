import { PublicShell, publicAccountMetadata } from "@/components/public-shell";

export const metadata = publicAccountMetadata("Nueva contraseña");

export default function ResetPasswordLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <PublicShell>{children}</PublicShell>;
}
