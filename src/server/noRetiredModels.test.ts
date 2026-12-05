import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

// 2026-11-30 (Reina's FaceTime): Anthropic retired claude-sonnet-4-5 today and every call failed with 404
// ("model … was not found. It was retired on 2026-11-30"): Matilda's opening, intro, replies and goodbye.
// Why the human caught it: Reina's call had no Matilda. Why the logs did not stop it: each failure logged, but nothing
// compared the models in code with the retired list. Why the lab missed it: tests mock the model; none asks which model
// ids live code would call. Add a model here the day Anthropic retires it.
const RETIRED = ["claude-sonnet-4-5"];

it("no live code calls a retired model", () => {
  let hits = "";
  try {
    hits = execFileSync("git", ["grep", "-n", "-E", RETIRED.join("|"), "--", "src", "web/src",
      ":!*.test.ts", ":!*.test.tsx", ":!src/fixtures/**",
      // Contract 70: the price table prices past calls of retired models in her records; it never calls a model.
      ":!src/shared/aiPriceTable.ts"], { encoding: "utf8", cwd: process.cwd() }).trim();
  } catch (error) {
    if ((error as { status?: number }).status !== 1) throw error; // git grep exits 1 when nothing matches
  }
  expect(hits).toBe("");
}, 20_000);
