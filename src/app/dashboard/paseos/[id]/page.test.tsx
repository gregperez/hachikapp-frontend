import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedPet } from "@/lib/types";

const PET_ID = "5b0b7a4e-3c1d-4f5e-8a9b-1c2d3e4f5a6b";

const nav = vi.hoisted(() => {
  const state = {
    pathname: "/dashboard/paseos/5b0b7a4e-3c1d-4f5e-8a9b-1c2d3e4f5a6b",
    params: { id: "5b0b7a4e-3c1d-4f5e-8a9b-1c2d3e4f5a6b" },
    search: new URLSearchParams(),
    router: { push: () => {}, replace: () => {}, refresh: () => {}, back: () => {} },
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

import WalkPage from "./page";

const LIMIT = "Llegaste al límite de comentarios de hoy para esta mascota";

/** What the API sends a walker (see the backend's shared PetResponse). */
const pet: SharedPet = {
  id: PET_ID, kind: "walker", name: "Luna", species: "dog", photoUrl: `/v1/shared/pets/${PET_ID}/photo?v=1`,
  breed: "Mestizo", color: "Café", sex: "female", size: "medium", distinctiveFeatures: "Mancha blanca en el pecho",
  health: { allergies: ["Pollo"], specialConditions: ["Epilepsia"], temperament: "Tímida con otros perros" },
  owner: { fullName: "Ana Pérez", phone: "+56 9 1234 5678", phoneAlt: "+56 9 8765 4321" },
  secondOwner: { fullName: "Pedro Pérez", phone: "+56 9 5555 0000" },
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ status, message: "Ok", data }), { status, headers: { "Content-Type": "application/json" } });
}

function problem(status: number, detail: string) {
  return new Response(JSON.stringify({ title: detail, detail, status }), { status, headers: { "Content-Type": "application/problem+json" } });
}

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let petAnswer: () => Response;
let commentAnswer: () => Response;

const realFetch = globalThis.fetch;
const base = `/api/backend/v1/shared/pets/${PET_ID}`;

function renderPage() {
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", body: init?.body };
    calls.push(call);
    if (call.url === base && call.method === "GET") return petAnswer();
    if (call.url === `${base}/comments` && call.method === "POST") return commentAnswer();
    return problem(404, "The requested resource was not found");
  }) as unknown as typeof fetch;
  render(<WalkPage />);
}

const commentCalls = () => calls.filter((call) => call.url === `${base}/comments`);

async function writeComment(text: string) {
  const box = await screen.findByLabelText(/Comentario/);
  if (text) await userEvent.type(box, text);
  await userEvent.click(screen.getByRole("button", { name: "Dejar un comentario" }));
}

describe("WalkPage", () => {
  beforeEach(() => {
    calls = [];
    petAnswer = () => json(pet);
    commentAnswer = () => new Response(null, { status: 204 });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("shows what a walker may see: photo, traits, health and both owners with their phones", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Luna", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Foto de Luna" })).toHaveAttribute("src", `/api/backend/v1/shared/pets/${PET_ID}/photo?v=1`);
    for (const text of ["Mestizo", "Café", "Hembra", "Mediano", "Mancha blanca en el pecho", "Pollo", "Epilepsia", "Tímida con otros perros", "Ana Pérez", "Pedro Pérez"]) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("link", { name: "+56 9 1234 5678" })).toHaveAttribute("href", "tel:+56912345678");
    expect(screen.getByRole("link", { name: "+56 9 8765 4321" })).toHaveAttribute("href", "tel:+56987654321");
    expect(screen.getByRole("link", { name: "+56 9 5555 0000" })).toHaveAttribute("href", "tel:+56955550000");
  });

  it("never renders chip, weight, birth date, surgeries or address, even if the payload carried them", async () => {
    petAnswer = () => json({
      ...pet,
      chipNumber: "900123456789012", weightKg: 12.5, birthDate: "2021-03-14",
      health: { ...pet.health, surgeries: ["Esterilización"] },
      owner: { ...pet.owner, address: "Av. Siempre Viva 742", comuna: "Ñuñoa" },
    });
    renderPage();
    await screen.findByRole("heading", { name: "Luna", level: 2 });
    const text = document.body.textContent ?? "";
    for (const hidden of ["900123456789012", "Chip", "Microchip", "12,5", "Peso", "Nacimiento", "2021", "Esterilización", "Cirugías", "Av. Siempre Viva", "Ñuñoa", "Dirección", "Comuna"]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("renders only the fields that are present, without placeholders", async () => {
    petAnswer = () => json({ id: PET_ID, kind: "walker", name: "Luna", species: "dog" });
    renderPage();
    await screen.findByRole("heading", { name: "Luna", level: 2 });
    const text = document.body.textContent ?? "";
    for (const absent of ["Sin registrar", "Sin especificar", "Raza", "Alergias", "Temperamento", "Dueño", "Segundo contacto", "Teléfono"]) {
      expect(text).not.toContain(absent);
    }
  });

  it("renders a phone twice without a duplicate-key warning when phone and phoneAlt match", async () => {
    petAnswer = () => json({ ...pet, owner: { fullName: "Ana Pérez", phone: "+56 9 1234 5678", phoneAlt: "+56 9 1234 5678" } });
    const original = console.error;
    const errors: string[] = [];
    console.error = (...args: unknown[]) => { errors.push(args.map(String).join(" ")); };
    try {
      renderPage();
      await screen.findByText("Ana Pérez");
      expect(screen.getAllByRole("link", { name: "+56 9 1234 5678" })).toHaveLength(2);
      expect(errors.filter((line) => /same key/i.test(line))).toEqual([]);
    } finally {
      console.error = original;
    }
  });

  it("shows a no-access state on 404", async () => {
    petAnswer = () => problem(404, "The requested resource was not found");
    renderPage();
    expect(await screen.findByText("No tienes acceso a esta mascota")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Volver a mis paseos/ })).toHaveAttribute("href", "/dashboard/paseos");
    expect(screen.queryByRole("button", { name: "Dejar un comentario" })).not.toBeInTheDocument();
  });

  it("caps the comment at 500 characters and shows the count", async () => {
    renderPage();
    const box = await screen.findByLabelText(/Comentario/);
    expect(box).toHaveAttribute("maxLength", "500");
    expect(screen.getByText("0/500")).toBeInTheDocument();
    await userEvent.type(box, "Paseo");
    expect(screen.getByText("5/500")).toBeInTheDocument();
  });

  it("sends the comment, confirms it and clears the box", async () => {
    renderPage();
    await writeComment("  Paseo tranquilo, tomó agua al volver.  ");
    expect(await screen.findByText("Comentario enviado. Su dueño lo verá en la ficha.")).toBeInTheDocument();
    expect(commentCalls()).toHaveLength(1);
    expect(commentCalls()[0].method).toBe("POST");
    expect(JSON.parse(commentCalls()[0].body as string)).toEqual({ body: "Paseo tranquilo, tomó agua al volver." });
    expect(screen.getByLabelText(/Comentario/)).toHaveValue("");
  });

  it("does not send an empty comment", async () => {
    renderPage();
    await writeComment("   ");
    expect(await screen.findByText("Escribe un comentario antes de enviarlo.")).toBeInTheDocument();
    expect(commentCalls()).toHaveLength(0);
  });

  it.each([
    ["409", () => problem(409, "The daily comment limit for this pet was reached")],
    ["429", () => problem(429, "Too many requests")],
  ])("tells the walker the daily limit was reached when the API answers %s", async (_label, answer) => {
    commentAnswer = answer;
    renderPage();
    await writeComment("Otro paseo");
    expect(await screen.findByText(LIMIT)).toBeInTheDocument();
    expect(screen.queryByText(/Comentario enviado/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Comentario/)).toHaveValue("Otro paseo");
  });

  it("tells the walker the access is gone when the comment answers 404", async () => {
    commentAnswer = () => problem(404, "The requested resource was not found");
    renderPage();
    await writeComment("Otro paseo");
    await waitFor(() => expect(commentCalls()).toHaveLength(1));
    expect(await screen.findByText("No tienes acceso a esta mascota")).toBeInTheDocument();
  });
});
