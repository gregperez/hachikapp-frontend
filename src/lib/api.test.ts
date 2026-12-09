import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, dataOf, errorMessage } from "@/lib/api";

describe("errorMessage", () => {
  it("maps a password validation problem", () => {
    const error = new ApiError("password must be stronger", 400, {
      code: "VALIDATION_ERROR",
      detail: "password does not meet the required policy",
    });

    expect(errorMessage(error)).toBe(
      "La contraseña no cumple la política vigente. Revisa los requisitos indicados.",
    );
  });

  it("translates a known API message", () => {
    const error = new ApiError("Invalid credentials", 401);

    expect(errorMessage(error)).toBe("Las credenciales no son válidas.");
  });

  it("translates the pet chip and photo problems from the API", () => {
    expect(errorMessage(new ApiError("Another pet of this account already uses this chip number", 409)))
      .toBe("Ya registraste otra mascota con ese número de chip. Revisa los dígitos.");
    expect(errorMessage(new ApiError("The photo must be a JPEG or PNG image up to 1 MiB and 2048 px per side", 422)))
      .toBe("La foto debe ser JPEG o PNG, pesar menos de 1 MB y medir hasta 2048 px por lado.");
  });

  it("returns a generic Error message", () => {
    expect(errorMessage(new Error("Fallo de red"))).toBe("Fallo de red");
  });

  it("falls back for unknown values", () => {
    expect(errorMessage({ unexpected: true })).toBe("Ocurrió un error inesperado.");
  });
});

describe("dataOf", () => {
  it("unwraps envelope data", () => {
    expect(dataOf({ status: 200, message: "ok", data: { id: "user-1" } })).toEqual({
      id: "user-1",
    });
  });
});

describe("tag errors", () => {
  it("translates the tag problems from the API", () => {
    expect(errorMessage(new ApiError("This tag is already linked", 409))).toBe("Esta placa ya está vinculada");
    expect(errorMessage(new ApiError("The pet already has 5 active tags", 409))).toBe("Tu mascota ya tiene 5 placas activas");
    expect(errorMessage(new ApiError("Tag not found", 404))).toBe("No encontramos esta placa");
    expect(errorMessage(new ApiError("Location already shared", 409))).toBe("Ya compartiste tu ubicación");
  });

  it("translates any 429 regardless of the detail text", () => {
    expect(errorMessage(new ApiError("Too many authentication attempts", 429)))
      .toBe("Hiciste muchos intentos. Espera un momento e intenta de nuevo.");
  });
});

describe("vaccine errors", () => {
  it("translates the vaccine and file problems from the API", () => {
    expect(errorMessage(new ApiError("The pet already has 200 vaccine records", 409))).toBe("Esta mascota ya tiene 200 registros de vacunas.");
    expect(errorMessage(new ApiError("The vaccine was updated by someone else", 409)))
      .toBe("Alguien más actualizó esta vacuna. Recarga para ver los cambios.");
    expect(errorMessage(new ApiError("The file must be a PDF, JPEG or PNG", 422))).toBe("El archivo debe ser PDF, JPEG o PNG.");
    expect(errorMessage(new ApiError("The file is too large", 413))).toBe("El archivo es demasiado grande.");
  });

  it("translates any 413 regardless of the detail text", () => {
    expect(errorMessage(new ApiError("Request Entity Too Large", 413))).toBe("El archivo es demasiado grande.");
  });
});

describe("vaccine not found", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function notFound() {
    return new Response(JSON.stringify({ title: "Not found", detail: "The requested resource was not found", status: 404 }), {
      status: 404,
      headers: { "Content-Type": "application/problem+json" },
    });
  }

  async function failure(path: string): Promise<unknown> {
    vi.stubGlobal("fetch", vi.fn(async () => notFound()));
    try {
      await api(path, { method: "PUT", body: "{}" });
    } catch (caught) {
      return caught;
    }
    throw new Error("expected the request to fail");
  }

  it("says the vaccine was not found for a 404 on a vaccine route", async () => {
    expect(errorMessage(await failure("v1/pets/p1/vaccines/v1"))).toBe("No encontramos esta vacuna");
    expect(errorMessage(await failure("/v1/pets/p1/vaccines"))).toBe("No encontramos esta vacuna");
    expect(errorMessage(await failure("v1/pets/p1/vaccines/v1/certificate"))).toBe("No encontramos esta vacuna");
  });

  it("keeps the generic text for other 404s", async () => {
    expect(errorMessage(await failure("v1/pets/p1"))).toBe("No encontramos lo que buscabas.");
    expect(errorMessage(await failure("v1/pets/p1/tags"))).toBe("No encontramos lo que buscabas.");
    expect(errorMessage(new ApiError("The requested resource was not found", 404))).toBe("No encontramos lo que buscabas.");
  });
});

describe("deworming errors", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("translates the deworming problems from the API", () => {
    expect(errorMessage(new ApiError("The pet already has 200 deworming records", 409))).toBe("Esta mascota ya tiene 200 registros de desparasitantes.");
    expect(errorMessage(new ApiError("The deworming was updated by someone else", 409)))
      .toBe("Alguien más actualizó este desparasitante. Recarga para ver los cambios.");
    expect(errorMessage(new ApiError("The photo must be a JPEG or PNG", 422))).toBe("La foto debe ser JPEG o PNG.");
    expect(errorMessage(new ApiError("Deworming contains invalid fields", 422))).toBe("Revisa los datos marcados en el formulario.");
  });

  async function failure(path: string): Promise<unknown> {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({ title: "Not found", detail: "The requested resource was not found", status: 404 }),
      { status: 404, headers: { "Content-Type": "application/problem+json" } },
    )));
    try {
      await api(path, { method: "PUT", body: "{}" });
    } catch (caught) {
      return caught;
    }
    throw new Error("expected the request to fail");
  }

  it("says the deworming was not found for a 404 on a deworming route", async () => {
    expect(errorMessage(await failure("v1/pets/p1/dewormings/d1"))).toBe("No encontramos este desparasitante");
    expect(errorMessage(await failure("/v1/pets/p1/dewormings"))).toBe("No encontramos este desparasitante");
    expect(errorMessage(await failure("v1/pets/p1/dewormings/d1/photo"))).toBe("No encontramos este desparasitante");
    expect(errorMessage(await failure("v1/pets/p1/vaccines/v1"))).toBe("No encontramos esta vacuna");
  });
});
