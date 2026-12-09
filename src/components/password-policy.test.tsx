import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PasswordPolicy, visiblePasswordChecks } from "@/components/password-policy";

describe("visiblePasswordChecks", () => {
  it("defaults to a minimum of 8 characters", () => {
    expect(visiblePasswordChecks("abcdefg").validLength).toBe(false);
    expect(visiblePasswordChecks("abcdefgh").validLength).toBe(true);
    expect(visiblePasswordChecks("abcdefgh").valid).toBe(true);
  });

  it("applies the given minimum", () => {
    expect(visiblePasswordChecks("abcdefghijk", "", "", 12).valid).toBe(false);
    expect(visiblePasswordChecks("abcdefghijkl", "", "", 12).valid).toBe(true);
  });

  it("counts characters, not UTF-16 units, and keeps the 128 maximum", () => {
    expect(visiblePasswordChecks("🐶🐶🐶🐶🐶🐶🐶🐶").validLength).toBe(true);
    expect(visiblePasswordChecks("a".repeat(128), "", "", 64).validLength).toBe(true);
    expect(visiblePasswordChecks("a".repeat(129), "", "", 64).validLength).toBe(false);
  });

  it("still rejects the name or parts of the email", () => {
    expect(visiblePasswordChecks("perro-de-ana-perez", "Ana Pérez", "ana@example.test").valid).toBe(false);
  });
});

describe("PasswordPolicy", () => {
  it("shows the default minimum of 8", () => {
    render(<PasswordPolicy password="" />);
    expect(screen.getByText("Entre 8 y 128 caracteres")).toBeInTheDocument();
  });

  it("shows the live minimum and checks against it", () => {
    render(<PasswordPolicy password="abcdefghij" minLength={12} />);
    const item = screen.getByText(/Entre 12 y 128 caracteres/).closest("li");
    expect(item).toHaveClass("policy-unmet");
  });

  it("marks the length as met once it reaches the live minimum", () => {
    render(<PasswordPolicy password="abcdefghijkl" minLength={12} />);
    expect(screen.getByText(/Entre 12 y 128 caracteres/).closest("li")).toHaveClass("policy-met");
  });
});
