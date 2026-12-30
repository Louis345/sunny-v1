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

// TUTOR-02 part 2: a prize she already owns is drawn with its lock open and nothing new is promised. A pass that wins
// no new prize gets the "cheer": her bars and confetti, no lock opening. Pictures only; the curtain draws no words.
describe("a prize she already owns, and the cheer for a pass", () => {
  const full = async (data: Record<string, unknown>) =>
    ((await import(/* @vite-ignore */ curtainFile)) as { normalize: (d: unknown) => Record<string, unknown> }).normalize(data);
  it("keeps owned as told, and never on the win itself (the win is the lock opening)", async () => {
    expect(await full({ mode: "reveal", filled: 2, total: 5, owned: true })).toMatchObject({ mode: "reveal", owned: true });
    expect(await full({ mode: "reveal", filled: 2, total: 5 })).toMatchObject({ owned: false });
    expect(await full({ mode: "unlock", filled: 5, total: 5, owned: true })).toMatchObject({ mode: "unlock", owned: false });
  });
  it("the cheer fills every bar, may be quick, is never wrapped, and is not the win", async () => {
    expect(await full({ mode: "cheer", filled: 0, total: 5, quick: true, wrapped: true, owned: true })).toMatchObject({ mode: "cheer", filled: 5, total: 5, quick: true, wrapped: false, owned: true });
  });
  it("the file draws no text on the stage for the cheer", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const source = fs.readFileSync(path.resolve(__dirname, "../../public/bonus/curtain/prize-reveal.js"), "utf8");
    expect(source).toContain(`data.mode === "cheer"`);
    expect(source).not.toMatch(/<text[\s>]|createTextNode|innerText/); // pictures only: no words are drawn on the stage
  });
});

// Owner, 2026-12-23: right answers she already gave fill her next star. Lab invariant: work she did is never drawn as nothing.
describe("the next star, partly filled", () => {
  const full = async (data: Record<string, unknown>) =>
    ((await import(/* @vite-ignore */ curtainFile)) as { normalize: (d: unknown) => Record<string, unknown> }).normalize(data);
  it("keeps what she earned, inside 0 to 1, and never on a full meter", async () => {
    expect(await full({ mode: "reveal", filled: 0, total: 5, part: 0.38 })).toMatchObject({ part: 0.38 });
    expect(await full({ mode: "reveal", filled: 0, total: 5 })).toMatchObject({ part: 0 });
    expect(await full({ mode: "reveal", filled: 0, total: 5, part: 7 })).toMatchObject({ part: 1 });
    expect(await full({ mode: "reveal", filled: 5, total: 5, part: 0.5 })).toMatchObject({ part: 0 });
  });
});
