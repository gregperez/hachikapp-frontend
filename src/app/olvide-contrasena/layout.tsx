import { PublicShell, publicAccountMetadata } from "@/components/public-shell";

export const metadata = publicAccountMetadata("Olvidé mi contraseña");

export default function ForgotPasswordLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <PublicShell>{children}</PublicShell>;
}
