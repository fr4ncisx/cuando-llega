import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Portal API — CuandoLlega",
  description: "Registro de desarrolladores y gestión de API Keys para consultar arribos, alertas y corredor de CuandoLlega.",
};

export default function DevelopersLayout({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh w-full flex-col">{children}</div>;
}
