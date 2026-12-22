import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { LIBRARY_GAMES, libraryGameForStep, libraryGameHtml, libraryGameOffer } from "./libraryGames";
import { retiredLibraryGames } from "./gameTrackRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";

// Owner, 2026-12-21 (replaces the 2026-12-07 rule "her own games only"): a hand-built 3D game is offered to every child
// in its subject. It is tried; if it does not work for her, her tutor's verdict takes it off her menu. The game travels,
// a child's data never does: not her saved scores, not her name, not her verdicts.
// Why a human caught it: one child's math boards never held a 3D game, and he asked why. Why the logs did not: the menu
// line printed games=none as if that were normal. Why the lab missed it: the tests asserted the lock itself.
const cookoff = path.join(process.cwd(), "web", "public", "games", "cookoff");
const handBuilt = Object.values(LIBRARY_GAMES).filter(game => game.role !== "teach");
const firstPlayers = [...new Set(handBuilt.map(game => game.childId))];
const mathGames = handBuilt.filter(game => game.subject === "math").map(game => game.id).sort(), spellingGames = handBuilt.filter(game => game.subject === "spelling").map(game => game.id).sort();
const ids = (subject: string, childId: string, retired?: ReadonlySet<string>) =>
  libraryGameOffer({ subject, encounterOffered: true, childId, retired }).games.filter(game => game.role !== "teach").map(game => game.id).sort();

describe("hand-built 3D games are shared; a child's data is not", () => {
  it("offers and places every subject game for either child", () => {
    expect([mathGames.length, spellingGames.length, firstPlayers.length]).toEqual([2, 2, 2]);
    for (const child of firstPlayers) {
      expect(ids("math", child)).toEqual(mathGames);
      expect(ids("spelling", child)).toEqual(spellingGames);
      for (const game of handBuilt) expect(libraryGameForStep(game.id, game.role)).toBe(game.id);
    }
  });

  it("takes a game her tutor retired off her own menu only, and a later verdict can bring it back", () => {
    const cycle = (childId: string, homeworkId: string, verdict: string, at: string) => ({ childId, homeworkId, domain: "math", observations: [],
      nodes: [{ nodeId: "n1", libraryGame: mathGames[0] }], decisionHistory: [{ createdAt: at, gameNotes: [{ nodeId: "n1", verdict, why: "x" }] }] }) as unknown as LearningCycleRecordV2;
    const cycles = [cycle("kid-a", "hw-1", "retire", "2026-12-01T10:00:00Z")];
    expect(ids("math", firstPlayers[0]!, retiredLibraryGames(cycles, "kid-a"))).toEqual(mathGames.slice(1));
    expect([...retiredLibraryGames(cycles, "kid-b")]).toEqual([]);
    expect([...retiredLibraryGames([cycle("kid-a", "hw-2", "reuse", "2026-12-09T10:00:00Z"), ...cycles], "kid-a")]).toEqual([]);
    expect([...retiredLibraryGames(cycles, "kid-a", new Set(["hw-1/n1"]))]).toEqual([mathGames[0]]);
  });

  it("gives each child her own saved scores in the same browser, and the first player keeps hers", () => {
    const boss = handBuilt.find(game => game.subject === "math" && game.role === "boss")!;
    const keyFor = (childId: string) => {
      const { html } = libraryGameHtml({ id: boss.id, childId, nodeId: "n", items: [{ itemId: "i", prompt: "12 ÷ 3", answer: "4" }] });
      const config = /id="sunny-game-config">(.*?)<\/script>/.exec(html)![1]!;
      const window: Record<string, unknown> = {};
      const quiet = { log() {}, warn() {} };
      vm.runInNewContext(fs.readFileSync(path.join(cookoff, "_library.js"), "utf8"), { window, console: quiet, location: { search: "" }, URLSearchParams,
        document: { getElementById: () => ({ textContent: config }), title: "" }, fetch: async () => ({ ok: false, status: 404 }), setTimeout });
      return (window.SunnyLibrary as { saveKey: (key: string) => string }).saveKey("best");
    };
    expect(keyFor(boss.childId)).toBe("best");
    expect(keyFor("kid-b")).toBe("best:kid-b");
    for (const { id } of handBuilt) {
      const source = fs.readFileSync(path.join(cookoff, id, "main.js"), "utf8");
      if (!source.includes("localStorage")) continue;
      for (const line of source.split("\n").filter(row => /localStorage\.(get|set)Item/.test(row))) expect(line, id).toMatch(/saveKey|SAVE_KEY|BEST_KEY/);
      expect(source, id).toMatch(/saveKey\?\.\(/);
    }
  });

  it("never says or shows one child's name to another", () => {
    let named = 0;
    for (const game of handBuilt) {
      const html = fs.readFileSync(path.join(cookoff, game.id, "index.html"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
      for (const name of firstPlayers) {
        const says = new RegExp(`\\b${name}\\b`, "i");
        expect(html.replace(/"text":[^\n]*/g, "").replace(/<[^>]*>/g, "").replace(/\/games\S*/g, ""), `${game.id} shows a name`).not.toMatch(says);
        const lines = [...html.matchAll(/"text":\s*"([^"]*)"/g)].map(match => match[1]!).filter(text => says.test(text));
        if (!lines.length) continue;
        named += lines.length;
        const rule = /const withoutName = (.*?);\n/.exec(fs.readFileSync(path.join(cookoff, game.id, "main.js"), "utf8"))![1]!;
        const strip = vm.runInNewContext(`(${rule})`) as (text: string, name: string) => string;
        for (const text of lines) expect(strip(text, name)).not.toMatch(says);
        expect(strip("Kidd! The spirits are awake!", "kidd")).toBe("The spirits are awake!");
        expect(strip("That's it, Kidd!", "kidd")).toBe("That's it!");
      }
    }
    expect(named).toBeGreaterThan(0);
  });
});
