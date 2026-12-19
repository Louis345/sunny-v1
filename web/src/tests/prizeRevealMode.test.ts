import { describe, expect, it } from "vitest";

const curtainFile = "../../public/bonus/curtain/prize-reveal.js";
type Shown = { mode: string; filled: number; total: number };
const shown = async (data: { mode: string; filled: number; total: number }): Promise<Shown> =>
  ((await import(/* @vite-ignore */ curtainFile)) as { normalize: (d: unknown) => Shown }).normalize(data);

// Lab invariant (2026-12-19 audit): a full meter earns her the test, not the prize. The curtain used to turn a full
// meter into the "you won it" finale on its own. Nobody caught it because the server and layer tests stop at the
// mode they send, and no child had filled a meter yet. The curtain plays only what it is told.
describe("the curtain never decides that she won", () => {
  it("a full meter lights its last bar and stays progress", async () => {
    expect(await shown({ mode: "progress", filled: 5, total: 5 })).toMatchObject({ mode: "progress", filled: 5, total: 5 });
  });
  it("a pass still plays the unlock", async () => {
    expect(await shown({ mode: "unlock", filled: 5, total: 5 })).toMatchObject({ mode: "unlock", filled: 5 });
  });
});
