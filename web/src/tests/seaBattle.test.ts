import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cells, fits, H, herPick, layFleet, SHIPS, W, type Shot } from "../games/seaBattleRules";

const read = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8");

describe("sea battle, the rules", () => {
  it("every fleet has all four ships, on the sea, none on top of another", () => {
    for (let n = 0; n < 500; n++) {
      const fleet = layFleet();
      expect(fleet.map((s) => s.n)).toEqual(SHIPS);
      fleet.forEach((s, i) => expect(fits(s, fleet.filter((_, k) => k !== i))).toBe(true));
    }
  });

  it("her companion never fires twice at one square, and a whole round always ends", () => {
    for (let n = 0; n < 200; n++) {
      const fleet = layFleet(), seen = new Map<string, Shot>(), sunk = new Set<string>();
      let shots = 0;
      while (fleet.some((s) => cells(s).some((k) => !seen.has(k.join())))) {
        const [c, r] = herPick(seen, sunk), key = `${c},${r}`;
        expect(seen.has(key)).toBe(false);
        const ship = fleet.find((s) => cells(s).some((k) => k.join() === key));
        seen.set(key, ship ? "hit" : "miss");
        if (ship && cells(ship).every((k) => seen.get(k.join()) === "hit")) cells(ship).forEach((k) => sunk.add(k.join()));
        if (++shots > W * H) throw new Error("the round never ends");
      }
    }
  });

  it("she can win: her companion follows a hit, but has no way to know where a ship is", () => {
    expect(herPick.length).toBeLessThanOrEqual(3); // seen shots, sunk squares, chance: the ships are not handed over
    const near = new Set(["2,2", "4,2", "3,1", "3,3"]);
    const picks = Array.from({ length: 400 }, () => herPick(new Map([["3,2", "hit"]]), new Set()).join());
    const close = picks.filter((k) => near.has(k)).length / picks.length;
    expect(close).toBeGreaterThan(0.7);
    expect(close).toBeLessThan(0.95);
  });
});

describe("sea battle, in the kiosk", () => {
  const game = read("src/games/seaBattle.ts");
  it("asks her chart who sits at the table, and is never told by anyone else", () => {
    expect(game).toContain("/api/companion/current/");
    expect(game).not.toMatch(/q\.get\("companion/);
    expect(game).not.toMatch(/companionName/);
  });

  it("reports one finished round through the shared contract", () => {
    expect(game).toContain("seaBattleComplete");
    expect(read("public/games/sea-battle.html")).toContain("sendNodeComplete({");
    expect(read("public/games/sea-battle.html")).toContain("/games/_contract.js");
  });

  it("is built with the site, where its page looks for it", () => {
    expect(read("package.json")).toContain("vite.sea-battle.config.ts");
    expect(read("vite.sea-battle.config.ts")).toContain("dist/games/sea-battle");
    expect(read("public/games/sea-battle.html")).toContain('src="/games/sea-battle/game.js"');
  });

  it("has its clip and picture for the curtain at her door", () => {
    for (const file of ["demo.webm", "demo.mp4", "poster.jpg"]) expect(existsSync(resolve(__dirname, "../../public/bonus/curtain/prize", `sea-battle-${file}`)), file).toBe(true);
  });
});
