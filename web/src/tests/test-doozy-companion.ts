import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { COMPANION_MANIFEST } from "../companion/companions.generated";
import { CASHIER_IDS, cashierFrame, nextCashier } from "../components/closet/cashierRoster";

describe("Doozy, a companion like the others", () => {
  it("can be picked in the showroom, marked as a private model", () => {
    const doozy = COMPANION_MANIFEST.find((entry) => entry.id === "doozy");
    expect(doozy).toMatchObject({ name: "Doozy", vrmUrl: "/companions/doozy.vrm", privateModel: true });
  });

  it("also takes turns behind the store counter, like the others", () => {
    const before = CASHIER_IDS[(CASHIER_IDS as readonly string[]).indexOf("doozy") - 1] ?? null;
    expect(CASHIER_IDS).toContain("doozy");
    expect(nextCashier(before, "elli")).toBe("doozy");
  });

  it("fits her whole tall head and helmet at the counter, and moves nobody else's camera", () => {
    // Her model: hips 0.587 m, head joint 1.149 m, helmet horns 1.611 m.
    expect(cashierFrame("doozy", 1.149, 0.587).top).toBeGreaterThan(1.611);
    for (const id of CASHIER_IDS.filter((cashier) => cashier !== "doozy")) {
      expect(cashierFrame(id, 1.5, 1).top).toBeCloseTo(1.725);
      expect(cashierFrame(id, 1.5, 1).bottom).toBeCloseTo(0.94);
    }
  });

  it("is never the cashier while she is the companion in the store", () => {
    let last: ReturnType<typeof nextCashier> | null = null;
    for (let visit = 0; visit < 10; visit++) {
      last = nextCashier(last, "doozy");
      expect(last).not.toBe("doozy");
    }
  });

  it("keeps every private model file out of git", () => {
    const tracked = execFileSync("git", ["ls-files", "public/companions"], { encoding: "utf8" });
    const hidden = COMPANION_MANIFEST.filter((entry) => (entry as { privateModel?: boolean }).privateModel);
    expect(hidden.length).toBeGreaterThan(0);
    for (const entry of hidden) expect(tracked).not.toContain(entry.vrmUrl.replace(/^\//, ""));
  });
});
