import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assignCompanion } from "../chart/companionAssignment";
import { getChildChart } from "../profiles/childChart";
import { CompanionRegistry } from "../prompts/companions/registry";
import { companionCardForChild, recordCallForChild } from "./companionCard";
import { faceOffOffer } from "./faceOff";

// 2026-12-28: a child called a companion, heard her, and saw another one in the game. Voice and games each had their own
// list of who exists. Contract 92 in LEARNING_FEEDBACK_LOOP.md.
const repo = process.cwd();
const folders = fs.readdirSync(path.join(repo, "src/prompts/companions"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const definition = (id: string) => JSON.parse(fs.readFileSync(path.join(repo, "src/prompts/companions", id, "companion.json"), "utf8")) as { name: string; vrmPath: string; voiceId: string; introOnly?: boolean };
const callOnly = folders.filter((id) => definition(id).introOnly === true);

let rootDir = "";
const configWith = (companionId: string) => {
  const config = JSON.parse(fs.readFileSync(path.join(repo, "children.config.json"), "utf8")) as { childCompanionIds: Record<string, string> };
  fs.writeFileSync(path.join(rootDir, "children.config.json"), JSON.stringify({ ...config, childCompanionIds: { tester: companionId } }));
};
beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-one-list-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "charts"));
  configWith("elli");
  fs.mkdirSync(path.join(rootDir, "src/context/tester"), { recursive: true });
  fs.copyFileSync(path.join(repo, "src/context/qa_map/learning_profile.json"), path.join(rootDir, "src/context/tester/learning_profile.json"));
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(rootDir, { recursive: true, force: true }); });
const at = (nowIso: string) => ({ rootDir, nowIso });

describe("whoever she calls is the one every game seats", () => {
  it.each(folders)("%s: her call puts her own name, body and voice on the card, and hanging up takes them off", (id) => {
    const { name, vrmPath, voiceId } = definition(id);
    expect(recordCallForChild("tester", id, true, at("2026-01-05T10:00:00.000Z"))).toBe(true);
    expect(companionCardForChild("tester", at("2026-01-05T10:01:00.000Z"))).toMatchObject({ companionId: id, vrmUrl: vrmPath, voiceId, ...(id === "elli" ? {} : { name }) });
    expect(recordCallForChild("tester", id, false, at("2026-01-05T10:02:00.000Z"))).toBe(true);
    expect(companionCardForChild("tester", at("2026-01-05T10:03:00.000Z")).companionId).toBe("elli");
  });

  it("a refused call is an error in the log", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(recordCallForChild("tester", "nobody", true, at("2026-01-05T10:00:00.000Z"))).toBe(false);
    expect(error.mock.calls.flat().join(" ")).toMatch(/\[companion\] \[call\] \[refused\].*companion=nobody/);
  });

  it("the voice routes look her up in the same list, with no list of their own", () => {
    const routes = fs.readFileSync(path.join(repo, "src/server/routes.ts"), "utf8");
    expect(routes.match(/CompanionRegistry\.findCallable\(/g)).toHaveLength(4);
    expect(routes).not.toMatch(/introOnly|CompanionRegistry\.getById/);
    expect(folders.filter((id) => !CompanionRegistry.findCallable(id))).toEqual([]);
    expect(CompanionRegistry.findCallable("nobody")).toBeUndefined();
  });
});

describe("a companion who can only be called is still never hers to choose", () => {
  it("there is one to test, and she is not among the choosable", () => {
    expect(callOnly.length).toBeGreaterThan(0);
    expect(CompanionRegistry.getAll().map((row) => row.id).sort()).toEqual(folders.filter((id) => !callOnly.includes(id)).sort());
    for (const id of callOnly) expect(() => CompanionRegistry.getById(id)).toThrow(/unknown companion/);
  });

  it.each(callOnly)("%s: neither the config nor a swap makes her the main companion, and she is in no face-off", (id) => {
    configWith(id);
    expect(getChildChart("tester", { rootDir }).companion.presetId).toBe("elli");
    configWith("elli");
    assignCompanion("tester", { companionId: id, fromCompanionId: "elli", via: "door_swap", at: "2026-01-05T10:00:00.000Z" });
    expect(getChildChart("tester", { rootDir }).companion.presetId).toBe("elli");
    expect(faceOffOffer("tester", { rootDir }).challengers.map((row) => row.id)).not.toContain(id);
  });

  it.each(callOnly)("%s: the closet still leaves her out of its fitting list", (id) => {
    const manifest = fs.readFileSync(path.join(repo, "web/src/companion/companions.generated.ts"), "utf8");
    expect(manifest.slice(manifest.indexOf(`"id": "${id}"`)).split(/\n {2}\},?\n/)[0]).toContain('"introOnly": true');
    expect(fs.readFileSync(path.join(repo, "web/src/components/closet/closetItems.ts"), "utf8")).toContain("filter((entry) => !entry.introOnly)");
  });
});

/** Every game file that draws or names a companion. A game asks the card; it never decides. */
describe("no game takes its companion from anywhere but the card", () => {
  const walk = (dir: string): string[] => fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    return entry.isDirectory() ? walk(file) : /\.(ts|tsx|js|html)$/.test(entry.name) ? [file] : [];
  });
  const games = [...walk("web/src/games"), ...walk("web/public/games")].map((file) => ({ file, text: fs.readFileSync(path.join(repo, file), "utf8") }));
  const hits = (rule: (text: string) => boolean) => games.filter(({ text }) => rule(text)).map(({ file }) => file).sort();
  const named = (known: Record<string, string>) => Object.keys(known).sort();
  const ids = folders.join("|");

  it("finds the games", () => { expect(games.length).toBeGreaterThan(20); });

  it("a file that draws a companion asks the card, itself or through the shared game library", () => {
    const known = {
      "web/src/games/airHockeyRival.ts": "draws the card airHockey.ts hands it",
      "web/src/games/spaceInvaders3dCast.ts": "draws the card spaceInvaders3d.ts hands it",
    };
    expect(hits((text) => /loadDressedBody\(|VRMLoaderPlugin|\/companions\/[\w-]+\.vrm/.test(text)
      && !/\/api\/companion\/current\/|\b(SunnyLibrary|SL|LIB)\.loadCompanion\(/.test(text))).toEqual(named(known));
  });

  it("no body is written into a game, except the plain model shown when nobody can be asked", () => {
    const known = { "web/src/games/spaceInvaders3d.ts": "the page opened with no child, to try it out" };
    expect(hits((text) => (text.match(/\/companions\/[\w-]+\.vrm/g) ?? []).some((body) => body !== "/companions/sample.vrm"))).toEqual(named(known));
  });

  it("no game is told who she is by its address", () => {
    const known = {
      "web/public/games/_contract.js": "passes an old name on to a watcher; no game draws or speaks from it",
      "web/public/games/cookoff/elli-classroom/index.html": "?vrm= tries a model in the lab; without it, the shared library",
      "web/src/games/spaceInvaders3d.ts": "the page opened with no child, to try it out",
    };
    expect(hits((text) => /\.get\(["'](companion|companionId|companionName|vrm)["']\)/.test(text))).toEqual(named(known));
  });

  // Known and open, in BUGS.md. A scan of code cannot see two more: the films on the prize curtain show one fixed
  // companion, and the mystery game list (childrenConfig.ts) still follows the config file, not the chart.
  it("no game keeps its own list of companions", () => {
    const known = { "web/public/games/chess/lines.js": "recorded coach voices exist for two companions only; everyone else gets the first" };
    expect(hits((text) => new RegExp(`\\[\\s*["'](${ids})["']\\s*[,\\]]`).test(text))).toEqual(named(known));
  });
});
