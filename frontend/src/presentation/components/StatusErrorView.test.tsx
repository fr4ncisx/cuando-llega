import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { StatusErrorView } from "./StatusErrorView";

describe("StatusErrorView", () => {
  test("renders 4xx status badge, heading, and primary link", () => {
    render(
      <StatusErrorView
        status="403"
        title="Acceso bloqueado"
        description="Tu clave superó el límite permitido."
        primaryAction={{ label: "Ir al acceso", href: "/" }}
      />,
    );

    expect(screen.queryByText("HTTP 403")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Acceso bloqueado" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir al acceso" })).toHaveAttribute("href", "/");
  });

  test("renders 5xx retry button and triggers callback", async () => {
    const onRetry = vi.fn();
    render(
      <StatusErrorView
        status="503"
        showTechnicalStatus
        title="Servicio temporalmente no disponible"
        description="Reintentá en unos segundos."
        primaryAction={{ label: "Reintentar", onClick: onRetry }}
        secondaryAction={{ label: "Referencia API", href: "/docs" }}
      />,
    );

    expect(screen.getByText("HTTP 503")).toBeInTheDocument();
    screen.getByRole("button", { name: "Reintentar" }).click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Referencia API" })).toHaveAttribute("href", "/docs");
  });
});
