import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CallGamePlayer } from "../components/CallGamePlayer";
import { FISH_GOAL, newPond, newRun, ninjaFacts, pondFacts, COINS_IN_ALL, ROOFS, stepPond, stepRun, jump, aimNet, scoop, type Pond, type Run } from "../games/matsuriRules";
import { openRound, type Show } from "../games/matsuriRound";
import { ownedCallGame } from "../../../src/shared/rewardBreakGames";

const DT = 1 / 60, dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const read = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8");
const GAMES = [
  { id: "ninja-neko", entry: "src/games/ninjaNeko.ts", name: "Ninja Neko" },
  { id: "kingyo-sukui", entry: "src/games/kingyoSukui.ts", name: "Kingyo Sukui" },
] as const;

/** Runs a whole run; `hand` says whether she taps this frame. */
function wholeRun(hand: (r: Run) => boolean): { run: Run; seconds: number; events: string[] } {
  const run = newRun(); let seconds = 0; const events: string[] = [];
  while (!run.over && seconds < 300) { if (hand(run)) jump(run); events.push(...stepRun(run, DT).map((e) => e.kind)); seconds += DT; }
  return { run, seconds, events };
}

describe("ninja neko, a run over the roofs", () => {
  it("ends on the last roof, standing, even if she never taps: a fall bounces the cat back up", () => {
    const { run, seconds, events } = wholeRun(() => false);
    expect(run.over).toBe(true); expect(run.y).toBeCloseTo(0.17); expect(events).toContain("fall"); expect(events.filter((e) => e === "over")).toHaveLength(1);
    expect(seconds).toBeGreaterThan(40); expect(seconds).toBeLessThan(90);
  });
  it("rewards jumping: a child who jumps near the edge gets most of the coins and never falls", () => {
    const { run, events } = wholeRun((r) => r.edge < 1); expect(events).not.toContain("fall"); expect(run.got.size).toBeGreaterThan(COINS_IN_ALL * 0.7); expect(run.got.size).toBeLessThanOrEqual(COINS_IN_ALL);
    expect(run.got.size).toBeGreaterThan(wholeRun(() => false).run.got.size);
  });
  it("cannot jump twice in the air, and nothing counts after the end", () => {
    const r = newRun(); stepRun(r, DT); expect(jump(r)).toBe(true); expect(jump(r)).toBe(false);
    const { run } = wholeRun((q) => q.edge < 1), had = run.got.size; for (let i = 0; i < 300; i++) expect(stepRun(run, DT)).toEqual([]); expect(run.got.size).toBe(had); expect(jump(run)).toBe(false);
  });
  it("counts each coin once, and plays itself for ever behind the start picture", () => {
    const { run, events } = wholeRun((r) => r.edge < 1); expect(events.filter((e) => e === "coin")).toHaveLength(run.got.size);
    const shown = newRun(Infinity); for (let i = 0; i < 60 * 120; i++) { if (shown.edge < 1) jump(shown); stepRun(shown, DT); } expect(shown.over).toBe(false); expect(shown.dist).toBeGreaterThan(ROOFS * 14);
  });
});

/** Scoops at a fish whenever the net is free; `miss` is how far off her hand is. */
function wholePond(seed: number, miss: number): { pond: Pond; seconds: number; events: string[] } {
  const chance = dice(seed), pond = newPond(chance); let seconds = 0; const events: string[] = [];
  while (!pond.over && seconds < 600) {
    if (pond.dip < 0) { const f = pond.fish.find((q) => q.state === "swim"); if (f) { aimNet(pond, f.x + (chance() - 0.5) * miss, f.z + (chance() - 0.5) * miss); if (chance() < 0.04) scoop(pond); } }
    events.push(...stepPond(pond, seconds, DT, chance).map((e) => e.kind)); seconds += DT;
  }
  return { pond, seconds, events };
}

describe("kingyo sukui, one bowl of goldfish", () => {
  it("ends when the bowl is full, with exactly that many fish in it, for a careful and a clumsy hand", () => {
    for (let s = 1; s <= 8; s++) for (const miss of [0.2, 1.6]) { const { pond, events } = wholePond(s, miss); expect(pond.over, `seed ${s}`).toBe(true); expect(pond.got).toBe(FISH_GOAL); expect(pond.fish.filter((f) => f.state === "bowl")).toHaveLength(FISH_GOAL); expect(events.filter((e) => e === "over")).toHaveLength(1); expect(events.filter((e) => e === "catch")).toHaveLength(FISH_GOAL); }
  });
  it("keeps every swimming fish and the net inside the pool", () => {
    const chance = dice(5), pond = newPond(chance); aimNet(pond, 99, -99);
    for (let i = 0; i < 60 * 60; i++) { stepPond(pond, i * DT, DT, chance); for (const f of pond.fish) { expect(Math.abs(f.x)).toBeLessThanOrEqual(3.5); expect(Math.abs(f.z)).toBeLessThanOrEqual(2.15); } }
    expect(Math.abs(pond.net.x)).toBeLessThan(3.5); expect(Math.abs(pond.net.z)).toBeLessThan(2.15);
  });
  it("one scoop at a time, and an empty scoop catches nothing", () => {
    const pond = newPond(dice(2)); pond.fish.forEach((f) => { f.x = -3; f.z = -1.5; f.s = 0; }); aimNet(pond, 2, 1); pond.net.x = 2; pond.net.z = 1;
    expect(scoop(pond)).toBe(true); expect(scoop(pond)).toBe(false); const events: string[] = []; for (let i = 0; i < 60; i++) events.push(...stepPond(pond, 0, DT, dice(1)).map((e) => e.kind)); expect(events).toContain("miss"); expect(pond.got).toBe(0);
  });
});

it("tells her companion only what both can see, and nothing about learning", () => {
  const said = [...ninjaFacts("door", newRun()), ...ninjaFacts("play", newRun()), ...ninjaFacts("end", newRun()), ...pondFacts("door", newPond(dice(1))), ...pondFacts("play", newPond(dice(1))), ...pondFacts("end", newPond(dice(1)))];
  expect(said.join(" ")).toContain("not started"); expect(said.join(" ")).not.toMatch(/accuracy|lesson|learn|spelling|score/i); for (const fact of said) expect(fact.length).toBeLessThan(400);
});

// ---------- the page around each game ----------
type Win = Window & { matsuriComplete?: (r: unknown) => void; sendNodeComplete?: (r: unknown) => void; GameBridge?: unknown };
const win = window as unknown as Win;
/** The real page's own markup and its own small scripts, as a browser would run them; `framed` is the kiosk's game player. */
function openPage(id: string, framed: boolean): void {
  const page = new DOMParser().parseFromString(read(`public/games/${id}.html`), "text/html"), scripts = [...page.querySelectorAll("script:not([src])")].map((s) => s.textContent ?? "");
  page.querySelectorAll("script").forEach((s) => s.remove()); document.body.innerHTML = page.body.innerHTML;
  vi.spyOn(window, "parent", "get").mockReturnValue((framed ? { postMessage: vi.fn() } : window) as never);
  for (const code of scripts) new Function(code)();
}
const wayOut = () => document.querySelector<HTMLAnchorElement>("a#leave");
const fakeShow = (): Show & { stopped: number; begun: number } => ({ stopped: 0, begun: 0, begin() { this.begun++; }, stop() { this.stopped++; }, facts: () => ["fact"] });
const ENDED = { result: "win" as const, accuracy: 0.8, moves: 12 };

describe.each(GAMES)("$id, in the kiosk", ({ id, entry, name }) => {
  const page = read(`public/games/${id}.html`), game = read(entry);
  let sent: ReturnType<typeof vi.fn>;
  beforeEach(() => { sent = vi.fn(); win.sendNodeComplete = sent as never; win.GameBridge = { reportState: vi.fn() }; });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); document.body.innerHTML = ""; delete win.matsuriComplete; delete win.sendNodeComplete; delete win.GameBridge; });

  // The way out is a plain picture link in the page itself: it is there before the game has loaded, and if it never loads.
  it("has a picture way out from the first moment, and on every screen", () => {
    openPage(id, false); const seen = () => { const a = wayOut(); expect(a).not.toBeNull(); expect(a!.hidden).toBe(false); expect(a!.getAttribute("href")).toBe("/"); expect(a!.querySelector("svg")).not.toBeNull(); expect(a!.textContent!.trim()).toBe(""); expect(a!.getAttribute("aria-label")).toBe("leave"); };
    seen(); const show = fakeShow(), round = openRound(id, show); seen();
    document.getElementById("play")!.click(); expect(show.begun).toBe(1); expect(round.scene).toBe("play"); seen(); round.finish(ENDED); expect(round.scene).toBe("end"); seen();
  });
  it("nothing on the page covers the way out", () => {
    const z = (selector: string) => Number(new RegExp(`${selector}\\s*\\{[^}]*z-index:\\s*(\\d+)`).exec(page)?.[1] ?? 0);
    expect(z("#leave")).toBeGreaterThan(Math.max(0, ...[...page.matchAll(/#(?!leave)[\w-]+\s*\{[^}]*z-index:\s*(\d+)/g)].map((m) => Number(m[1])))); expect(page).not.toMatch(/#leave[^{]*\{[^}]*(display:\s*none|visibility|opacity:\s*0)/);
  });
  it("in the game player the way out is the player's own house picture, at any moment, and only that one", () => {
    openPage(id, true); expect(wayOut()!.hidden).toBe(true); document.body.innerHTML = "";
    const card = ownedCallGame(`game:${id}`)!; expect(card).toMatchObject({ name, file: `${id}.html`, fullScreen: true }); vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    const back = vi.fn(); render(<CallGamePlayer game={card} childId="demo-child" childName="Kid" companionName="Elli" onBack={back} from="prize" backLabel="Back" />);
    fireEvent.click(screen.getByRole("button", { name: "Back" })); expect(back).toHaveBeenCalledOnce();
  });
  it("leaving stops the drawing once", () => {
    openPage(id, false); const show = fakeShow(); openRound(id, show); act(() => { window.dispatchEvent(new Event("pagehide")); window.dispatchEvent(new Event("pagehide")); }); expect(show.stopped).toBe(1);
  });
  it("reports one finished game once, as play with nothing graded", () => {
    openPage(id, true); const round = openRound(id, fakeShow()); round.finish(ENDED); expect(sent).not.toHaveBeenCalled(); // not before she has started
    document.getElementById("play")!.click(); round.finish(ENDED); round.finish(ENDED);
    expect(sent).toHaveBeenCalledOnce(); expect(sent.mock.calls[0]![0]).toMatchObject({ completed: true, flaggedWords: [], result: "win", accuracy: 0.8, moves: 12 }); expect(sent.mock.calls[0]![0]).not.toHaveProperty("targetResults");
    expect(page).toContain("/games/_contract.js"); expect(page).toContain("sendNodeComplete({");
  });
  it("offers another go only where nobody else closes the screen", () => {
    vi.useFakeTimers(); for (const framed of [true, false]) { openPage(id, framed); const round = openRound(id, fakeShow()), play = document.getElementById("play")!; expect(play.hidden).toBe(false); play.click(); expect(play.hidden).toBe(true); round.finish(ENDED); vi.advanceTimersByTime(4000); expect(play.hidden).toBe(framed); }
  });
  it("shows pictures, never words, and never speaks or asks for anything", () => {
    openPage(id, false); expect(document.body.textContent!.replace(/\s/g, "")).toMatch(/^\d*$/);
    for (const code of [game, read("src/games/matsuriKit.ts"), read("src/games/matsuriRound.ts")]) expect(code).not.toMatch(/speechSynthesis|SpeechSynthesis|\/api\/|fetch\(|new Audio\(/);
  });
  it("is built with the site, where its page looks for it, and has its clip and picture for the curtain", () => {
    expect(read("package.json")).toContain(`MATSURI_GAME=${id} vite build -c vite.matsuri.config.ts`); expect(read("vite.matsuri.config.ts")).toContain(entry); expect(page).toContain(`src="/games/${id}/game.js"`);
    for (const file of ["demo.webm", "demo.mp4", "poster.jpg"]) expect(existsSync(resolve(__dirname, "../../public/bonus/curtain/prize", `${id}-${file}`)), file).toBe(true);
  });
});

it("draws one fish picture for every fish the bowl needs, so she sees how many are left", () => { openPage("kingyo-sukui", true); expect(document.querySelectorAll("#tally svg")).toHaveLength(FISH_GOAL); vi.restoreAllMocks(); document.body.innerHTML = ""; });

// The goldfish mock once drew a black frame: a negative colour reached pow(), and the soft light spread the bad pixel.
it("never lets a negative colour reach pow in the water, and caps how many pixels are drawn", () => {
  const water = read("src/games/kingyoSukui.ts"); for (const call of water.matchAll(/pow\(([^,]*)/g)) expect(call[1]).toMatch(/^clamp\(/); expect(water).toMatch(/pow\(clamp\(col,0\.,/);
  expect(read("src/games/matsuriKit.ts")).toMatch(/setPixelRatio\(Math\.min\(devicePixelRatio \|\| 1, 1\.5,/);
});
