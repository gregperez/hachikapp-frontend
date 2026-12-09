import { describe, expect, it } from "vitest";
import { captureConsole } from "@/test/console";

const SECRET = "Sx9q-4LkJh_GfDsAzXcVbNmQwErTyUiOp1234567890";

describe("captureConsole", () => {
  it("catches a secret carried by an Error, which JSON.stringify would turn into {}", async () => {
    const logged = await captureConsole(async () => {
      console.error(new Error(`could not verify ${SECRET}`));
    });
    expect(JSON.stringify([new Error(SECRET)])).not.toContain(SECRET);
    expect(logged).toContain(SECRET);
  });

  it("catches a secret nested in an Error's cause", async () => {
    const logged = await captureConsole(async () => {
      console.warn("failed", new Error("outer", { cause: new Error(SECRET) }));
    });
    expect(logged).toContain(SECRET);
  });

  it("catches strings and objects on every level", async () => {
    const logged = await captureConsole(async () => {
      console.log("a", SECRET);
      console.info({ token: `${SECRET}-info` });
      console.debug([`${SECRET}-debug`]);
    });
    expect(logged).toContain(SECRET);
    expect(logged).toContain(`${SECRET}-info`);
    expect(logged).toContain(`${SECRET}-debug`);
  });

  it("restores the console even when the steps throw", async () => {
    const original = console.error;
    await captureConsole(async () => {
      throw new Error("boom");
    }).catch(() => {});
    expect(console.error).toBe(original);
  });
});
