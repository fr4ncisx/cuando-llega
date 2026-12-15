"use client";

import { Home } from "lucide-react";
import { StatusErrorView } from "@/presentation/components/StatusErrorView";

export default function RouteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <StatusErrorView
      status="500"
      title="Algo salió mal"
      description="No pudimos mostrar esta pantalla en este momento. Probá recargar en unos segundos."
      primaryAction={{ label: "Reintentar", onClick: () => reset() }}
      secondaryAction={{
        label: "Inicio",
        href: "/",
        icon: <Home aria-hidden="true" className="h-4 w-4" />,
      }}
    />
  );
}
