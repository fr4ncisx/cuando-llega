"use client";

import { StatusErrorView } from "@/presentation/components/StatusErrorView";

export default function AdminRouteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <StatusErrorView
      status="500"
      showTechnicalStatus
      headingSize="lg"
      title="No pudimos cargar el panel"
      description="Probá actualizar la sesión o reintentá en unos momentos."
      primaryAction={{ label: "Reintentar", onClick: () => reset() }}
      secondaryAction={{ label: "Volver al acceso", href: "/admin/login" }}
    />
  );
}
