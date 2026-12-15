import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DevelopersShell } from "./DevelopersShell";

export const metadata: Metadata = {
  title: "Portal API — CuandoLlega",
  description: "Registro de desarrolladores y gestión de API Keys para consultar arribos, alertas y corredor de CuandoLlega.",
};

export default function DevelopersLayout({ children }: { children: ReactNode }) {
  return <DevelopersShell>{children}</DevelopersShell>;
}
