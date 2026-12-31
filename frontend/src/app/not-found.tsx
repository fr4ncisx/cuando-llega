import { BookOpen, Home, KeyRound } from "lucide-react";
import { headers } from "next/headers";
import { isDevelopersHost, resolveTrustedRequestHost } from "@/domain/developers-url";
import { StatusErrorView } from "@/presentation/components/StatusErrorView";

export default async function NotFound() {
  const headerStore = await headers();
  const rawHost = resolveTrustedRequestHost(
    headerStore.get("x-forwarded-host"),
    headerStore.get("host"),
    "localhost",
    [process.env.NEXT_PUBLIC_APP_URL, process.env.CORS_ALLOWED_ORIGIN],
  );
  const isDevelopers =
    headerStore.get("x-cl-surface") === "developers" || isDevelopersHost(rawHost);

  if (isDevelopers) {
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

  return (
    <StatusErrorView
      status="404"
      title="No encontramos esta página"
      description="La dirección puede estar mal escrita o ya no estar disponible."
      primaryAction={{
        label: "Volver a horarios",
        href: "/",
        icon: <Home aria-hidden="true" className="h-4 w-4" />,
      }}
    />
  );
}
