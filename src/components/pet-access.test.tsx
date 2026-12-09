import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessEntry } from "@/lib/types";
import { PetAccess } from "./pet-access";

const PET = "2f1c5a0e-6a43-4f8e-9a51-0c2f3f9b7d11";

function entry(over: Partial<AccessEntry> = {}): AccessEntry {
  return { id: "a1", kind: "vet", status: "active", name: "Dra. Vera Soto", clinic: "Clínica Sur", verified: true, requestedAt: "2026-03-10T12:00:00Z", decidedAt: "2026-03-11T12:00:00Z", ...over };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}
function problem(status: number, detail: string, code = "CONFLICT") {
  return new Response(JSON.stringify({ status, detail, code }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let list: AccessEntry[];

function stub(handler?: (call: Call) => Response | undefined) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url, method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    const special = handler?.(call);
    if (special) return special;
    if (call.method === "GET") return json(list);
    return new Response(null, { status: 204 });
  }));
}

describe("PetAccess", () => {
  beforeEach(() => { calls = []; list = []; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("renders the anchor, empty text and the invite form", async () => {
    stub();
    render(<PetAccess petId={PET} />);
    expect(await screen.findByText("Nadie más tiene acceso a esta ficha.")).toBeInTheDocument();
    expect(document.getElementById("accesos")).not.toBeNull();
    expect(screen.getByLabelText("Correo del paseador")).toBeInTheDocument();
  });

  it("says that a vet's access includes vaccines, dewormings and the medical history", async () => {
    list = [entry({ id: "p1", status: "pending", decidedAt: undefined })];
    stub();
    render(<PetAccess petId={PET} />);
    await screen.findByText("Solicitudes pendientes");
    expect(screen.getByText("El acceso de un veterinario incluye sus vacunas, desparasitantes e historial médico.")).toBeInTheDocument();
  });

  it("lists active accesses with type, clinic, date and verification badges", async () => {
    list = [
      entry(),
      entry({ id: "a2", name: "Dr. Suspendido", verified: false }),
      entry({ id: "a3", kind: "walker", name: "Pedro Paseos", clinic: undefined, verified: true }),
    ];
    stub();
    render(<PetAccess petId={PET} />);
    expect(await screen.findByText("Dra. Vera Soto")).toBeInTheDocument();
    expect(screen.getAllByText(/Clínica Sur/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Veterinario")).toHaveLength(2);
    expect(screen.getByText("Paseador")).toBeInTheDocument();
    expect(screen.getAllByText("Veterinario verificado")).toHaveLength(1);
    expect(screen.getAllByText("Veterinario suspendido")).toHaveLength(1);
    expect(screen.getAllByText(/Desde el/).length).toBeGreaterThan(0);
  });

  it("approves a pending request and reloads", async () => {
    list = [entry({ id: "p1", status: "pending", decidedAt: undefined })];
    stub();
    render(<PetAccess petId={PET} />);
    expect(await screen.findByText("Dra. Vera Soto")).toBeInTheDocument();
    expect(screen.getByText(/Clínica Sur/)).toBeInTheDocument();
    list = [entry({ id: "p1" })];
    await userEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Quitar acceso/ })).toBeInTheDocument());
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toBe("/api/backend/v1/access/p1/approve");
  });

  it("rejects a pending request", async () => {
    list = [entry({ id: "p1", status: "pending" })];
    stub();
    render(<PetAccess petId={PET} />);
    await screen.findByText("Dra. Vera Soto");
    list = [];
    await userEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    expect(await screen.findByText("Nadie más tiene acceso a esta ficha.")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "POST")?.url).toBe("/api/backend/v1/access/p1/reject");
  });

  it("disables approving a suspended vet and explains why", async () => {
    list = [entry({ id: "p1", status: "pending", verified: false })];
    stub();
    render(<PetAccess petId={PET} />);
    await screen.findByText("Dra. Vera Soto");
    const approve = screen.getByRole("button", { name: "Aprobar" });
    expect(approve).toBeDisabled();
    expect(approve.getAttribute("title")).toMatch(/suspendido/);
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeEnabled();
  });

  it("explains a 409 when the vet was suspended after the list loaded", async () => {
    list = [entry({ id: "p1", status: "pending", verified: true })];
    stub((c) => (c.url.endsWith("/approve") ? problem(409, "The vet is suspended; the request cannot be approved now") : undefined));
    render(<PetAccess petId={PET} />);
    await screen.findByText("Dra. Vera Soto");
    await userEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    expect(await screen.findByText(/está suspendido/)).toBeInTheDocument();
  });

  it("scrolls to the section once after loading when the url hash is #accesos", async () => {
    const original = HTMLElement.prototype.scrollIntoView;
    const scrolled: Element[] = [];
    const scroll = vi.fn(function (this: Element) { scrolled.push(this); });
    HTMLElement.prototype.scrollIntoView = scroll;
    const previous = window.location.hash;
    window.location.hash = "#accesos";
    try {
      stub();
      render(<PetAccess petId={PET} />);
      await screen.findByText("Nadie más tiene acceso a esta ficha.");
      await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
      expect(scrolled[0]).toBe(document.getElementById("accesos"));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(scroll).toHaveBeenCalledTimes(1);
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
      window.location.hash = previous;
    }
  });

  it("does not scroll without the #accesos hash", async () => {
    const original = HTMLElement.prototype.scrollIntoView;
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      stub();
      render(<PetAccess petId={PET} />);
      await screen.findByText("Nadie más tiene acceso a esta ficha.");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it("revokes only after confirmation", async () => {
    list = [entry()];
    stub();
    render(<PetAccess petId={PET} />);
    await screen.findByText("Dra. Vera Soto");
    await userEvent.click(screen.getByRole("button", { name: "Quitar acceso a Dra. Vera Soto" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Quitar acceso a Dra. Vera Soto" }));
    const group = screen.getByRole("group");
    list = [];
    await userEvent.click(within(group).getByRole("button", { name: "Quitar acceso" }));
    expect(await screen.findByText("Nadie más tiene acceso a esta ficha.")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "DELETE")?.url).toBe("/api/backend/v1/access/a1");
  });

  it("invites a walker and shows success", async () => {
    stub();
    render(<PetAccess petId={PET} />);
    await screen.findByText("Nadie más tiene acceso a esta ficha.");
    await userEvent.type(screen.getByLabelText("Correo del paseador"), "pedro@correo.cl");
    await userEvent.click(screen.getByRole("button", { name: "Invitar" }));
    expect(await screen.findByText(/Invitación enviada/)).toBeInTheDocument();
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toBe(`/api/backend/v1/pets/${PET}/access/walkers`);
    expect(JSON.parse(post?.body as string)).toEqual({ email: "pedro@correo.cl" });
    expect((screen.getByLabelText("Correo del paseador") as HTMLInputElement).value).toBe("");
  });

  it.each([
    [409, "This email already belongs to another account type", /otro tipo de cuenta/],
    [409, "This walker account is deactivated and cannot be invited", /desactivada/],
    [429, "Too many", /demasiadas invitaciones/i],
    [503, "Walker invitations are not available yet", /no están disponibles/],
  ])("maps invite error %s (%s)", async (status, detail, expected) => {
    stub((c) => (c.url.endsWith("/access/walkers") ? problem(status, detail) : undefined));
    render(<PetAccess petId={PET} />);
    await screen.findByText("Nadie más tiene acceso a esta ficha.");
    await userEvent.type(screen.getByLabelText("Correo del paseador"), "pedro@correo.cl");
    await userEvent.click(screen.getByRole("button", { name: "Invitar" }));
    expect(await screen.findByText(expected)).toBeInTheDocument();
  });
});
