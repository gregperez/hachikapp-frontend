import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Comment } from "@/lib/types";
import { WalkerComments } from "./walker-comments";

const PET = "2f1c5a0e-6a43-4f8e-9a51-0c2f3f9b7d11";

function stub(data: Comment[] | Response) {
  vi.stubGlobal("fetch", vi.fn(async () => data instanceof Response ? data
    : new Response(JSON.stringify({ status: 200, message: "Ok", data }), { status: 200, headers: { "Content-Type": "application/json" } })));
}

describe("WalkerComments", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("shows the empty state and the anchor", async () => {
    stub([]);
    render(<WalkerComments petId={PET} />);
    expect(await screen.findByText("Aún no hay comentarios de paseadores.")).toBeInTheDocument();
    expect(document.getElementById("comentarios")).not.toBeNull();
  });

  it("lists comments in the order received (newest first) with name, text and date", async () => {
    stub([
      { id: "c2", walkerName: "Pedro Paseos", body: "Hoy corrió mucho", createdAt: "2026-03-12T15:00:00Z" },
      { id: "c1", walkerName: "Ana Paseos", body: "Se portó bien", createdAt: "2026-03-10T15:00:00Z" },
    ]);
    render(<WalkerComments petId={PET} />);
    expect(await screen.findByText("Hoy corrió mucho")).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Pedro Paseos");
    expect(items[1]).toHaveTextContent("Se portó bien");
    expect(items[1]).toHaveTextContent("2026");
  });

  it("scrolls to the section once after loading when the url hash is #comentarios", async () => {
    const original = HTMLElement.prototype.scrollIntoView;
    const scrolled: Element[] = [];
    const scroll = vi.fn(function (this: Element) { scrolled.push(this); });
    HTMLElement.prototype.scrollIntoView = scroll;
    const previous = window.location.hash;
    window.location.hash = "#comentarios";
    try {
      stub([]);
      render(<WalkerComments petId={PET} />);
      await screen.findByText("Aún no hay comentarios de paseadores.");
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
      expect(scrolled[0]).toBe(document.getElementById("comentarios"));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(scroll).toHaveBeenCalledTimes(1);
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
      window.location.hash = previous;
    }
  });

  it("does not scroll without the #comentarios hash", async () => {
    const original = HTMLElement.prototype.scrollIntoView;
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      stub([]);
      render(<WalkerComments petId={PET} />);
      await screen.findByText("Aún no hay comentarios de paseadores.");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it("shows a load error", async () => {
    stub(new Response(JSON.stringify({ status: 500, detail: "boom" }), { status: 500, headers: { "Content-Type": "application/problem+json" } }));
    render(<WalkerComments petId={PET} />);
    expect(await screen.findByText("boom")).toBeInTheDocument();
  });
});
