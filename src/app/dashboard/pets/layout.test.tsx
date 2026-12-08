import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/session-provider";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/dashboard/pets/new",
    params: {},
    search: new URLSearchParams(),
    replaced: [] as string[],
    router: { push: () => {}, replace: (href: string) => { state.replaced.push(href); }, refresh: () => {}, back: () => {} },
  };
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

import PetsLayout from "./layout";

const realFetch = globalThis.fetch;

function stub(accountType?: string) {
  globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({
    status: 200,
    message: "Ok",
    data: { id: "u1", name: "N", email: "n@example.com", active: true, isAdmin: false, roles: [], permissions: [], accountType },
  }), { status: 200, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
}

describe("PetsLayout (owner-only pages)", () => {
  beforeEach(() => { nav.replaced.length = 0; });
  afterEach(() => { globalThis.fetch = realFetch; });

  it.each([
    ["vet", "/dashboard/pacientes"],
    ["walker", "/dashboard/paseos"],
  ])("sends a %s to their home and never renders the owner page", async (accountType, home) => {
    stub(accountType);
    render(<SessionProvider><PetsLayout><p>owner page</p></PetsLayout></SessionProvider>);
    await waitFor(() => expect(nav.replaced).toEqual([home]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("owner page")).toBeNull();
  });

  it.each([["owner"], [undefined]])("renders the page for accountType %s", async (accountType) => {
    stub(accountType);
    render(<SessionProvider><PetsLayout><p>owner page</p></PetsLayout></SessionProvider>);
    expect(await screen.findByText("owner page")).toBeInTheDocument();
    expect(nav.replaced).toEqual([]);
  });

  it("shows a loader, not the page, while the session is loading", () => {
    globalThis.fetch = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    render(<SessionProvider><PetsLayout><p>owner page</p></PetsLayout></SessionProvider>);
    expect(screen.queryByText("owner page")).toBeNull();
  });
});
