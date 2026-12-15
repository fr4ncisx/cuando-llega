import { BookOpen, KeyRound } from "lucide-react";
import { StatusErrorView } from "@/presentation/components/StatusErrorView";

export default function DevelopersNotFound() {
  return (
    <StatusErrorView
      status="404"
      showTechnicalStatus
      title="No encontramos esta ruta del portal"
      description="Verificá la dirección ingresada o consultá la referencia interactiva de la API."
      primaryAction={{
        label: "Referencia API",
        href: "/docs",
        icon: <BookOpen aria-hidden="true" className="h-4 w-4" />,
      }}
      secondaryAction={{
        label: "Acceso y claves",
        href: "/",
        icon: <KeyRound aria-hidden="true" className="h-4 w-4" />,
      }}
    />
  );
}
