import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RequestAccessButton } from "./request-access-button";

const CODE = "ABC123";
const NEUTRAL = "Listo. Si corresponde, avisamos a los dueños. Te llegará un aviso cuando respondan.";

type Call = { url: string; method: string; body?: unknown };

function reply(status: number, data?: unknown) {
  return new Response(JSON.stringify(data === undefined ? {} : { status, message: "Ok", data }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function stub(me: () => Response | Promise<Response>, post: () => Response | Promise<Response> = () => reply(200, { message: "x" })) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url, method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    return call.method === "POST" ? post() : me();
  }));
  return calls;
}

const account = (accountType: string, verified?: boolean) => () => reply(200, { id: "u1", name: "N", accountType, verified });

async function settle(calls: Call[]) {
  await waitFor(() => expect(calls.some((c) => c.url.endsWith("v1/users/me"))).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 20));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("RequestAccessButton", () => {
  it("shows the button to a verified vet and POSTs exactly the tag code", async () => {
    const calls = stub(account("vet", true));
    render(<RequestAccessButton code={CODE} />);
    await userEvent.click(await screen.findByRole("button", { name: "Solicitar acceso" }));
    expect(await screen.findByText(NEUTRAL)).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/api/backend/v1/access/requests/by-tag");
    expect(JSON.parse(post.body as string)).toEqual({ code: CODE });
    expect(screen.getByRole("button", { name: "Solicitar acceso" })).toBeDisabled();
  });

  it.each([
    ["unverified vet", account("vet", false)],
    ["owner", account("owner")],
    ["walker", account("walker")],
    ["no session", () => reply(401)],
    ["network error", () => { throw new TypeError("network"); }],
    ["non-JSON answer", () => new Response("<html>", { status: 200 })],
  ])("shows nothing for %s", async (_name, me) => {
    const calls = stub(me);
    render(<RequestAccessButton code={CODE} />);
    await settle(calls);
    expect(screen.queryByRole("button")).toBeNull();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it.each([404, 409])("shows the same neutral message on %i", async (status) => {
    stub(account("vet", true), () => reply(status));
    render(<RequestAccessButton code={CODE} />);
    await userEvent.click(await screen.findByRole("button", { name: "Solicitar acceso" }));
    expect(await screen.findByText(NEUTRAL)).toBeInTheDocument();
  });

  const problem = (status: number, detail: string) => () =>
    new Response(JSON.stringify({ status, detail }), { status, headers: { "Content-Type": "application/problem+json" } });

  it.each([
    ["a network error", () => { throw new TypeError("Failed to fetch"); }, "Failed to fetch"],
    ["500", problem(500, "boom"), "boom"],
    ["401", problem(401, "Authentication required"), "Authentication required"],
    ["403", problem(403, "You do not have permission to perform this action"), "No tienes permiso para realizar esta acción."],
  ])("reports %s as an error, not as sent, and keeps the button usable", async (_label, post, text) => {
    stub(account("vet", true), post as () => Response);
    render(<RequestAccessButton code={CODE} />);
    await userEvent.click(await screen.findByRole("button", { name: "Solicitar acceso" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.queryByText(NEUTRAL)).toBeNull();
    expect(screen.getByRole("button", { name: "Solicitar acceso" })).toBeEnabled();
  });

  it("answers 429 with a retry message and keeps the button usable", async () => {
    stub(account("vet", true), () => reply(429));
    render(<RequestAccessButton code={CODE} />);
    await userEvent.click(await screen.findByRole("button", { name: "Solicitar acceso" }));
    expect(await screen.findByText("Demasiados intentos, intenta más tarde")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Solicitar acceso" })).toBeEnabled();
  });
});
