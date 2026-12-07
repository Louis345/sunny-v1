import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { SandboxChild } from "./cases";
import { assertAnonymous, buildAsk, frameDoc, playable, runSandbox, staticChecks } from "./sandbox";

const speller: SandboxChild = {
  id: "child-a", grade: 3, words: ["night", "climb", "knife"], missedWords: ["climb"],
  soul: "Loves volcanoes and dragons.",
  library: ["Lava Lanes (Quest)", "Dragon Hoard (Boss)"],
};
const mathKid: SandboxChild = {
  id: "child-b", subject: "math", grade: 3, words: [], missedWords: [],
  skill: "Division as equal groups",
  problems: [{ itemId: "p1", display: "12 ÷ 3", answer: "4" }, { itemId: "p2", display: "20 ÷ 5", answer: "4" }],
  soul: "Loves racing and beating her best time.",
  library: ["Turbo Track (Quest)", "Photo Finish (Boss)"],
};

const dirs: string[] = [];
const childrenDir = (children: unknown[], banned?: string[]) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bench-children-"));
  dirs.push(dir);
  children.forEach(child => fs.writeFileSync(path.join(dir, `${(child as SandboxChild).id}.json`), JSON.stringify(child)));
  if (banned) fs.writeFileSync(path.join(dir, "_banned.json"), JSON.stringify(banned));
  return dir;
};
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

describe("the Boss ask", () => {
  it("asks for something new beside the games she already has, each word hidden and typed alone", () => {
    const { prompt } = buildAsk(speller, "boss");
    expect(prompt).toContain("Lava Lanes (Quest)");
    expect(prompt).toContain("Dragon Hoard (Boss)");
    expect(prompt).toMatch(/new/i);
    expect(prompt).toMatch(/without help/i);
    expect(prompt).toMatch(/quest/i);
  });

  it("explains the Boss: everything she practiced, a fight that is intense and rewarding, any library", () => {
    const { prompt } = buildAsk(speller, "boss");
    expect(prompt).toMatch(/boss/i);
    expect(prompt).toMatch(/everything she (has )?practiced/i);
    expect(prompt).toMatch(/intense/i);
    expect(prompt).toMatch(/reward/i);
    expect(prompt).toMatch(/three\.js/i);
    expect(prompt).toContain("cdn.jsdelivr.net");
  });

  it("lets a game load a library from an approved CDN, and nothing else from outside", () => {
    const three = `<html><head><script src="https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js"></script></head><body><script>window.fireAttemptEvent({});window.sendNodeComplete({});parent.postMessage({type:"narration_request"},"*");const w=window.GAME_PARAMS.words</script></body></html>`;
    expect(staticChecks(three, speller).find(check => check.name === "no internet")?.passed).toBe(true);
    const evil = three.replace("https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js", "https://evil.example.com/x.js");
    expect(staticChecks(evil, speller).find(check => check.name === "no internet")?.passed).toBe(false);
    expect(staticChecks(three.replace("const w", "fetch('https://cdn.jsdelivr.net/x');const w"), speller).find(check => check.name === "no internet")?.passed).toBe(false);
    expect(frameDoc(three, speller)).toContain("https://cdn.jsdelivr.net");
    expect(frameDoc(three, speller)).not.toContain("https://evil.example.com");
  });
});

describe("the kids' page", () => {
  it("shows each game's maker by name, since the kids judge honestly anyway", async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "bench-out-")); dirs.push(out);
    const { file } = await runSandbox({ models: ["gpt-6.2-sol", "gemini-4-neon", "claude-fable-5-2"], variant: "boss", childrenDir: childrenDir([speller]), dry: true, skipBrowser: true, outputRoot: out });
    const page = fs.readFileSync(file, "utf8");
    for (const label of ["GPT-6.2 Sol", "Gemini 4 Neon", "Fable 5.2"]) expect(page).toContain(`"label":"${label}"`);
  });

  it("asks how much she liked each game, with faces, and lets grown-ups score creativity and graphics", () => {
    const page = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "play-page.html"), "utf8");
    expect(page).toContain('id="rate"');
    for (const face of ["🔥", "👍", "😴"]) expect(page).toContain(face);
    expect(page).toContain("['creativity','graphics'].forEach");
    expect(page).toContain("sel.dataset.score=score");
  });

  // 2026-12-07: a child with spelling and math rounds was walked through spelling only; the math round never showed.
  it("lets a child with two subjects choose spelling or math", async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "bench-out-")); dirs.push(out);
    const both = [{ ...speller, player: "Kid" }, { ...mathKid, id: "child-c", player: "Kid" }];
    const { file } = await runSandbox({ models: ["gpt-6.2-sol"], variant: "boss", childrenDir: childrenDir(both), dry: true, skipBrowser: true, outputRoot: out });
    const page = fs.readFileSync(file, "utf8");
    expect(page).toContain('"subject":"spelling"');
    expect(page).toContain('"subject":"math"');
    expect(page).toContain('id="subject"');
    expect(page).toContain("b.dataset.subject=s");
  });

  it("gives every model the same ask, proven by its fingerprint", () => {
    expect(buildAsk(speller, "boss").hash).toBe(buildAsk(speller, "boss").hash);
    expect(buildAsk(speller, "boss").hash).not.toBe(buildAsk(speller, "plain").hash);
  });
});

describe("math, on the same footing", () => {
  it("asks for a math Boss with her problems, bound through Sunny's contract", () => {
    const { prompt } = buildAsk(mathKid, "boss");
    expect(prompt).toContain("Division as equal groups");
    expect(prompt).toContain("12 ÷ 3");
    expect(prompt).toContain("GAME_PARAMS.itemBindings");
    expect(prompt).toContain('domain: "math"');
    expect(prompt).not.toMatch(/spelling words/i);
    expect(prompt).toContain("Turbo Track (Quest)");
  });

  it("checks a math game reports math answers and carries every problem", () => {
    const good = `<html><body><script>const items=window.GAME_PARAMS.itemBindings;window.fireAttemptEvent({domain:"math",target:"p1",attemptedValue:"4",correct:true});window.sendNodeComplete({completed:true});parent.postMessage({type:"narration_request",text:"go"},"*")</script></body></html>`;
    const checks = staticChecks(good, mathKid);
    expect(checks.find(check => check.name === "reports answers")?.passed).toBe(true);
    expect(checks.find(check => check.name === "all her problems in the game")?.passed).toBe(true);
    // 2026-12-06: a real game read them as window.GAME_PARAMS?.itemBindings and was wrongly marked as missing them.
    expect(staticChecks(good.replace("window.GAME_PARAMS.itemBindings", "window.GAME_PARAMS?.itemBindings"), mathKid).find(check => check.name === "all her problems in the game")?.passed).toBe(true);
    expect(staticChecks(`<script>const w = window.GAME_PARAMS?.words</script>`, speller).find(check => check.name === "all her words in the game")?.passed).toBe(true);
    const spellingOnly = good.replace('domain:"math"', 'domain:"spelling"').replace("GAME_PARAMS.itemBindings", "[]");
    expect(staticChecks(spellingOnly, mathKid).find(check => check.name === "all her problems in the game")?.passed).toBe(false);
  });

  it("builds a playable math game in a $0 dry run", async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "bench-out-")); dirs.push(out);
    const { run } = await runSandbox({ models: ["claude-opus-5-5", "gpt-6.2-sol", "gemini-4-neon"], variant: "boss", childrenDir: childrenDir([speller, mathKid]), dry: true, skipBrowser: true, outputRoot: out });
    expect(run.cases.map(row => row.child.id)).toEqual(["child-a", "child-b"]);
    for (const row of run.cases) {
      expect(row.candidates).toHaveLength(3);
      for (const candidate of row.candidates) expect(playable(candidate)).toBe(true);
    }
    const mathGame = run.cases[1]!.candidates[0]!;
    expect(mathGame.checks.find(check => check.name === "all her problems in the game")?.passed).toBe(true);
    expect(mathGame.html).toContain('domain:"math"');
  });
});

describe("anonymous children only", () => {
  it("refuses an ask that carries a banned term", () => {
    expect(() => assertAnonymous("Build a game for Zara, whose birthday is April ninth", ["zara", "april ninth"])).toThrow(/sandbox_not_anonymous/);
    expect(() => assertAnonymous("Build a game for a child who loves racing", ["zara", "mika"])).not.toThrow();
  });

  it("matches whole words, so an ordinary word that contains a name is not a false alarm", () => {
    expect(() => assertAnonymous("a bazaar cake", ["zaar"])).not.toThrow();
  });

  it("refuses a real child's id even from the owner's folder", async () => {
    await expect(runSandbox({ models: ["claude-opus-5-5"], childrenDir: childrenDir([{ ...speller, id: "ila" }]), dry: true, skipBrowser: true, outputRoot: os.tmpdir() })).rejects.toThrow(/sandbox_real_child_refused:ila/);
  });

  it("stops the run before any model is asked when a child file leaks a banned term", async () => {
    const leaky = { ...speller, soul: "Mika's friend. Loves dragons." };
    await expect(runSandbox({ models: ["claude-opus-5-5"], childrenDir: childrenDir([leaky], ["mika"]), dry: true, skipBrowser: true, outputRoot: os.tmpdir() })).rejects.toThrow(/sandbox_not_anonymous/);
  });
});
