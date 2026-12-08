import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedPetSummary } from "@/lib/types";

const nav = vi.hoisted(() => {
  const state = { pathname: "/dashboard/paseos", params: {}, search: new URLSearchParams(), router: { push: () => {}, replace: () => {}, refresh: () => {}, back: () => {} } };
  // Also exposed globally so the suite can run where vi.mock is unavailable; harmless under vitest.
  (globalThis as { __nav?: unknown }).__nav = state;
  return state;
});

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useParams: () => nav.params,
  useSearchParams: () => nav.search,
  useRouter: () => nav.router,
}));

import WalksPage from "./page";

const walks: SharedPetSummary[] = [
  { id: "p1", kind: "walker", name: "Luna", species: "dog", photoUrl: "/v1/shared/pets/p1/photo?v=1" },
  { id: "p2", kind: "walker", name: "Michi", species: "cat" },
];

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string) {
  return new Response(JSON.stringify({ title: detail, detail, status }), { status, headers: { "Content-Type": "application/problem+json" } });
}

let listAnswer: () => Response;
const realFetch = globalThis.fetch;

function renderPage() {
  globalThis.fetch = vi.fn(async (url: string) => {
    if (String(url).endsWith("/v1/shared/pets")) return listAnswer();
    return problem(404, "The requested resource was not found");
  }) as unknown as typeof fetch;
  render(<WalksPage />);
}

describe("WalksPage", () => {
  beforeEach(() => {
    listAnswer = () => json(walks);
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("lists the pets shared with the walker, with photo and species, linking to each one", async () => {
    renderPage();
    const luna = await screen.findByRole("link", { name: /Luna/ });
    expect(luna).toHaveAttribute("href", "/dashboard/paseos/p1");
    expect(luna).toHaveTextContent("Perro");
    expect(screen.getByRole("img", { name: "Foto de Luna" })).toHaveAttribute("src", "/api/backend/v1/shared/pets/p1/photo?v=1");
    const michi = screen.getByRole("link", { name: /Michi/ });
    expect(michi).toHaveAttribute("href", "/dashboard/paseos/p2");
    expect(michi).toHaveTextContent("Gato");
    expect(document.body.textContent).not.toContain("Chip");
  });

  it("shows an empty state when nobody shared a pet yet", async () => {
    listAnswer = () => json([]);
    renderPage();
    expect(await screen.findByText("Aún no tienes paseos")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows the error when the list cannot be loaded", async () => {
    listAnswer = () => problem(500, "boom");
    renderPage();
    expect(await screen.findByText("boom")).toBeInTheDocument();
    expect(screen.queryByText("Aún no tienes paseos")).not.toBeInTheDocument();
  });
});
