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

// TUTOR-02 part 1: the big show plays once per prize; after that the stage appears at once. A full meter waiting for
// tomorrow's test shows the prize wrapped (with a sleeping moon); the win still plays only on "unlock".
describe("the quick stage and the wrapped prize", () => {
  const full = async (data: Record<string, unknown>) =>
    ((await import(/* @vite-ignore */ curtainFile)) as { normalize: (d: unknown) => Record<string, unknown> }).normalize(data);
  it("plays the big show unless told the stage is quick", async () => {
    expect(await full({ mode: "reveal", filled: 2, total: 5 })).toMatchObject({ quick: false, wrapped: false });
    expect(await full({ mode: "progress", filled: 3, total: 5, quick: true })).toMatchObject({ mode: "progress", quick: true, filled: 3 });
  });
  it("a wrapped prize is never the win, and a win is never quick or wrapped", async () => {
    expect(await full({ mode: "progress", filled: 5, total: 5, quick: true, wrapped: true })).toMatchObject({ mode: "progress", wrapped: true });
    expect(await full({ mode: "unlock", filled: 5, total: 5, quick: true, wrapped: true })).toMatchObject({ mode: "unlock", quick: false, wrapped: false });
  });
});
