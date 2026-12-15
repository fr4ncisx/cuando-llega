"use client";

import { BookOpen } from "lucide-react";
import { StatusErrorView } from "@/presentation/components/StatusErrorView";

export default function DevelopersError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <StatusErrorView
      status="500"
      showTechnicalStatus
      title="No pudimos cargar el portal"
      description="El servicio de desarrolladores tuvo un problema temporal. Reintentá en unos segundos."
      primaryAction={{ label: "Reintentar", onClick: () => reset() }}
      secondaryAction={{
        label: "Referencia API",
        href: "/docs",
        icon: <BookOpen aria-hidden="true" className="h-4 w-4" />,
      }}
    />
  );
}
