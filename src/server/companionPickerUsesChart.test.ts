import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Companion swap plan, step 3: the child picker's rows take each companion's settings from the id her chart names,
 * through the same lookup her session uses. No second map from a child's name to a companion.
 */
const routes = fs.readFileSync(path.join(__dirname, "routes.ts"), "utf8");

describe("the picker rows use the chart's companion", () => {
  it("has no map from a child to a companion, and no branch on a companion's name", () => {
    expect(routes).not.toMatch(/:\s*(ELLI|MATILDA)\b/);
    expect(routes).not.toMatch(/companionId === "(elli|matilda)"/);
  });

  it("uses the session's own lookup", () => {
    expect(routes).toContain("companionForSession(");
  });
});
