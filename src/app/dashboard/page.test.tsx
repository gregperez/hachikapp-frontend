import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/session-provider";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/dashboard",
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

import DashboardPage from "./page";

const realFetch = globalThis.fetch;
let urls: string[];

function json(data: unknown) {
  return new Response(JSON.stringify({ status: 200, message: "Ok", data }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function stub(accountType?: string) {
  globalThis.fetch = vi.fn(async (url: string) => {
    urls.push(String(url));
    if (String(url).endsWith("/v1/users/me")) {
      return json({ id: "u1", name: "Wilson Sayago", email: "w@example.com", active: true, isAdmin: true, roles: [], permissions: [], accountType });
    }
    if (String(url).includes("/v1/users?") || String(url).includes("/v1/roles?")) return json({ data: [], limit: 5, hasNext: false });
    return json({});
  }) as unknown as typeof fetch;
}

const adminQueries = () => urls.filter((url) => /\/v1\/users\?|\/v1\/roles\?|\/health\/ready/.test(url));

describe("DashboardPage", () => {
  beforeEach(() => { urls = []; nav.replaced.length = 0; });
  afterEach(() => { globalThis.fetch = realFetch; });

  it.each([
    ["vet", "/dashboard/pacientes"],
    ["walker", "/dashboard/paseos"],
  ])("sends a %s to their home without loading the overview", async (accountType, home) => {
    stub(accountType);
    render(<SessionProvider><DashboardPage /></SessionProvider>);
    await waitFor(() => expect(nav.replaced).toEqual([home]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(adminQueries()).toEqual([]);
    expect(screen.queryByText(/Hola,/)).toBeNull();
  });

  it.each([["owner"], [undefined]])("keeps the overview for accountType %s", async (accountType) => {
    stub(accountType);
    render(<SessionProvider><DashboardPage /></SessionProvider>);
    expect(await screen.findByText("Hola, Wilson")).toBeInTheDocument();
    await waitFor(() => expect(adminQueries()).toHaveLength(3));
    expect(nav.replaced).toEqual([]);
  });
});
