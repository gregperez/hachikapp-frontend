import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Notice, PageHeader } from "@/components/ui";

describe("PageHeader", () => {
  it("exposes the page title as a heading", () => {
    render(
      <PageHeader
        eyebrow="Administración"
        title="Usuarios"
        description="Gestiona las cuentas del sistema."
      />,
    );

    expect(screen.getByRole("heading", { level: 1, name: "Usuarios" })).toBeInTheDocument();
    expect(screen.getByText("Administración")).toBeInTheDocument();
    expect(screen.getByText("Gestiona las cuentas del sistema.")).toBeInTheDocument();
  });
});

describe("Notice", () => {
  it("renders nothing without a message", () => {
    const { container } = render(<Notice message="" kind="error" role="alert" />);
    expect(container.innerHTML).toBe("");
  });

  it("keeps the plain markup when no role or id is given", () => {
    render(<Notice message="Guardado" />);
    const notice = screen.getByText("Guardado");
    expect(notice).toHaveClass("notice", "success");
    expect(notice).not.toHaveAttribute("role");
    expect(notice).not.toHaveAttribute("id");
  });

  it("announces an alert and can be referenced by id", () => {
    render(<Notice message="Algo falló" kind="error" role="alert" id="form-error" />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Algo falló");
    expect(alert).toHaveAttribute("id", "form-error");
  });
});
