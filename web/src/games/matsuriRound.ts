/**
 * One round of a festival prize game on its page: the start picture, play, the end, and the one report through the
 * shared contract (web/public/games/_contract.js). No drawing here, so every screen can be tested without a graphics card.
 * The way out is a plain link in the page itself (#leave), so it works before this file has loaded and if it never does;
 * in the kiosk's game player the way out is the player's own house picture (CallGamePlayer.tsx), which records that she left.
 */
import type { Scene } from "./matsuriRules";

export type Ended = { result: "win"; accuracy: number; moves: number };
export type Show = { /** A new round starts. */ begin: () => void; /** The page closes: stop drawing and free the graphics memory. */ stop: () => void; /** Plain words for her companion on a call. */ facts: (scene: Scene) => string[] };
export type Round = { readonly scene: Scene; finish: (how: Ended) => void; touched: () => void; tell: () => void };
type Page = Window & { matsuriComplete?: (r: unknown) => void; GameBridge?: { reportState?: (progress: string, extras: object) => void } };

const AGAIN_AFTER_MS = 2600, IDLE_MS = 20_000;

export function openRound(id: string, show: Show): Round {
  const page = window as unknown as Page, framed = window.parent !== window, log = (what: string) => console.log(` 🎮 [${id}] ${what}`);
  const play = document.getElementById("play") as HTMLButtonElement;
  let scene: Scene = "door", startedAt = 0, lastTouch = 0, idle = 0, stopped = false;
  const enter = (next: Scene) => { scene = next; document.body.dataset.scene = next; tell(); };
  const tell = () => { const send = page.GameBridge?.reportState; if (!send) { console.warn(` 🎮 [${id}] [facts] [not-told] reason=no_contract`); return; } send(`${id}: ${scene}`, { companionFacts: show.facts(scene) }); };
  const touched = () => { const now = Date.now(); if (scene === "play" && now - lastTouch > IDLE_MS) { idle++; log(`[child] [idle] seconds=${Math.round((now - lastTouch) / 1000)}`); } lastTouch = now; };
  play.hidden = false;
  play.onclick = () => { if (scene === "play") return; play.hidden = true; startedAt = lastTouch = Date.now(); idle = 0; show.begin(); log("[round] [start]"); enter("play"); };
  const finish = (how: Ended) => {
    if (scene !== "play") return; // one report for one round
    touched(); const spent = Date.now() - startedAt; log(`[round] [over] seconds=${Math.round(spent / 1000)} moves=${how.moves}`); enter("end");
    if (page.matsuriComplete) page.matsuriComplete({ ...how, xpEarned: 20, timeSpent_ms: spent, vitalSigns: { activeDuration_ms: spent, idleEvents: idle, abandonments: 0, reengagements: idle, frustrationSignals: [], flowSignals: [] } });
    else console.warn(` 🎮 [${id}] [round] [not-reported] reason=no_contract`);
    if (!framed) setTimeout(() => { if (scene === "end" && !stopped) play.hidden = false; }, AGAIN_AFTER_MS); // the game player closes itself after the end
  };
  addEventListener("pagehide", () => { if (stopped) return; stopped = true; show.stop(); log("[page] [closed]"); });
  addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); }); // the browser's back button brings a stopped page back
  enter("door");
  return { get scene() { return scene; }, finish, touched, tell };
}
