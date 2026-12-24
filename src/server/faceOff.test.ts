import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readCompanionAssignments, readFaceOffs } from "../chart/companionAssignment";
import { getChildChart } from "../profiles/childChart";
import { saveCompanionCarePlan } from "../profiles/companionCarePlan";
import { CompanionRegistry } from "../prompts/companions/registry";
import type { SubjectDoor } from "../shared/subjectDoor";
import { faceOffOffer, grantFaceOff, recordFaceOff } from "./faceOff";

/**
 * Companion swap: the face-off behind the big door. One face-off is offered per bar she fills (her own work toward
 * her tests). She judges it; the winner is her companion. The result is a dated fact in her chart, the companion
 * reference changes only when the challenger wins, and none of it is learning evidence.
 */
const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); roots.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })); });

function rootWithChild(): string {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-face-off-"));
  roots.push(rootDir);
  vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "charts"));
  const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), "children.config.json"), "utf8")) as { childCompanionIds: Record<string, string> };
  config.childCompanionIds = { tester: "elli" };
  fs.writeFileSync(path.join(rootDir, "children.config.json"), JSON.stringify(config));
  fs.mkdirSync(path.join(rootDir, "src", "context", "tester"), { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), "src/context/qa_map/learning_profile.json"), path.join(rootDir, "src", "context", "tester", "learning_profile.json"));
  return rootDir;
}
const door = (domain: SubjectDoor["domain"], reps: number, testDate = "2027-01-15"): SubjectDoor =>
  ({ domain, ready: true, building: false, testDate, current: domain === "spelling", testPlan: { testDate, repsToPass: 10, reps } });
const fullBar = [door("spelling", 10), door("math", 12)];

describe("the face-off behind the big door", () => {
  it("is not offered until her bar is full", () => {
    const rootDir = rootWithChild();
    expect(faceOffOffer("tester", { rootDir, doors: [] })).toMatchObject({ available: false, reason: "no_bar" });
    expect(faceOffOffer("tester", { rootDir, doors: [door("spelling", 10), door("math", 3)] })).toMatchObject({ available: false, reason: "bar_not_full" });
  });

  it("offers her companion against the other companions once her bar is full", () => {
    const rootDir = rootWithChild();
    const offer = faceOffOffer("tester", { rootDir, doors: fullBar });
    expect(offer.available).toBe(true);
    expect(offer.offerId).toBe("bar:math@2027-01-15|spelling@2027-01-15");
    expect(offer.current).toMatchObject({ id: "elli", name: "Elli" });
    expect(offer.challengers.length).toBe(CompanionRegistry.getAll().length - 1); // everyone she can call can stand in it
    expect(offer.challengers.map((challenger) => challenger.id)).toContain("hikari");
    expect(offer.challengers.map((challenger) => challenger.id)).not.toContain("elli");
    // Only companions marked ready for a face-off in their own file stand in one.
    expect(offer.challengers.map((challenger) => challenger.id).sort()).toEqual(CompanionRegistry.getAll().filter((companion) => companion.faceOff && companion.id !== "elli").map((companion) => companion.id).sort());
    for (const challenger of offer.challengers) { expect(challenger.name).toBeTruthy(); expect(challenger.body).toMatch(/\.vrm$/); }
  });

  it("says what each companion is wearing, so nobody stands there in the clothes she was changed out of", () => {
    const rootDir = rootWithChild(), chart = getChildChart("tester", { rootDir }), { plan } = chart.companionCare;
    saveCompanionCarePlan(chart, { ...plan, inventory: { ...plan.inventory, wearing: { elli: { accessoryItemId: "accessory:lab-hat" }, hikari: { outfitItemId: "outfit:lab-coat" } } } });
    const offer = faceOffOffer("tester", { rootDir, doors: fullBar });
    expect(offer.current.wearing).toEqual({ accessoryItemId: "accessory:lab-hat" });
    expect(offer.challengers.find((row) => row.id === "hikari")!.wearing).toEqual({ outfitItemId: "outfit:lab-coat" });
    expect(offer.challengers.find((row) => row.id === "melty")!.wearing).toBeNull();
  });

  it("makes the challenger her companion when the challenger wins, and records both facts with their date", () => {
    const rootDir = rootWithChild();
    const { offerId } = faceOffOffer("tester", { rootDir, doors: fullBar });
    const result = recordFaceOff("tester", { offerId: offerId!, challengerId: "hikari", winnerId: "hikari", stars: { current: 1, challenger: 3 } }, { rootDir, doors: fullBar, nowIso: "2027-01-10T16:00:00.000Z" });
    expect(result).toEqual({ ok: true, changed: true, companionId: "hikari" });
    expect(getChildChart("tester", { rootDir }).companion.presetId).toBe("hikari");
    expect(readCompanionAssignments("tester")).toEqual([{ companionId: "hikari", fromCompanionId: "elli", via: "door_swap", at: "2027-01-10T16:00:00.000Z" }]);
    expect(readFaceOffs("tester")).toEqual([{ offerId, currentId: "elli", challengerId: "hikari", winnerId: "hikari", starsCurrent: 1, starsChallenger: 3, at: "2027-01-10T16:00:00.000Z" }]);
  });

  it("changes nothing but the record when her own companion wins", () => {
    const rootDir = rootWithChild();
    const { offerId } = faceOffOffer("tester", { rootDir, doors: fullBar });
    expect(recordFaceOff("tester", { offerId: offerId!, challengerId: "hikari", winnerId: "elli", stars: { current: 3, challenger: 2 } }, { rootDir, doors: fullBar })).toEqual({ ok: true, changed: false, companionId: "elli" });
    expect(getChildChart("tester", { rootDir }).companion.presetId).toBe("elli");
    expect(readCompanionAssignments("tester")).toEqual([]);
    expect(readFaceOffs("tester")).toHaveLength(1);
  });

  it("is held once per bar: after it, the offer is gone until she fills a new bar", () => {
    const rootDir = rootWithChild();
    const { offerId } = faceOffOffer("tester", { rootDir, doors: fullBar });
    recordFaceOff("tester", { offerId: offerId!, challengerId: "hikari", winnerId: "hikari", stars: { current: 0, challenger: 3 } }, { rootDir, doors: fullBar });
    expect(faceOffOffer("tester", { rootDir, doors: fullBar })).toMatchObject({ available: false, reason: "already_held" });
    const nextBar = [door("spelling", 10, "2027-02-12"), door("math", 12, "2027-02-10")];
    expect(faceOffOffer("tester", { rootDir, doors: nextBar })).toMatchObject({ available: true, offerId: "bar:math@2027-02-10|spelling@2027-02-12", current: { id: "hikari" } });
  });

  it("gives the same answer to a repeated confirm and writes nothing twice", () => {
    const rootDir = rootWithChild();
    const { offerId } = faceOffOffer("tester", { rootDir, doors: fullBar });
    const input = { offerId: offerId!, challengerId: "hikari", winnerId: "hikari", stars: { current: 1, challenger: 3 } };
    const first = recordFaceOff("tester", input, { rootDir, doors: fullBar, nowIso: "2027-01-10T16:00:00.000Z" });
    expect(recordFaceOff("tester", input, { rootDir, doors: fullBar, nowIso: "2027-01-10T16:00:09.000Z" })).toEqual(first);
    expect(readFaceOffs("tester")).toHaveLength(1);
    expect(readCompanionAssignments("tester")).toHaveLength(1);
  });

  it("refuses a result that does not match the offer", () => {
    const rootDir = rootWithChild();
    const { offerId } = faceOffOffer("tester", { rootDir, doors: fullBar });
    const stars = { current: 1, challenger: 3 };
    expect(recordFaceOff("tester", { offerId: "bar:other", challengerId: "hikari", winnerId: "hikari", stars }, { rootDir, doors: fullBar })).toEqual({ ok: false, reason: "no_such_offer" });
    expect(recordFaceOff("tester", { offerId: offerId!, challengerId: "not-a-companion", winnerId: "elli", stars }, { rootDir, doors: fullBar })).toEqual({ ok: false, reason: "unknown_challenger" });
    expect(recordFaceOff("tester", { offerId: offerId!, challengerId: "hikari", winnerId: "matilda", stars }, { rootDir, doors: fullBar })).toEqual({ ok: false, reason: "winner_not_in_face_off" });
    expect(recordFaceOff("tester", { offerId: offerId!, challengerId: "hikari", winnerId: "hikari", stars }, { rootDir, doors: [door("spelling", 2)] })).toEqual({ ok: false, reason: "bar_not_full" });
    expect(readFaceOffs("tester")).toEqual([]);
  });

  // Owner, 2026-12-20: he can open one face-off for her before her bar is full (the same idea as opening a waiting
  // tutor challenge early). It is his grant, recorded with its date; it never changes her reps or her bar.
  describe("the owner opens one early", () => {
    it("offers a face-off although her bar is not full, or she has no bar at all", () => {
      const rootDir = rootWithChild(), notFull = [door("spelling", 2)];
      expect(grantFaceOff("tester", { nowIso: "2027-01-08T23:00:00.000Z" })).toMatchObject({ ok: true, offerId: expect.stringMatching(/^owner:2027-01-08/) });
      expect(faceOffOffer("tester", { rootDir, doors: notFull })).toMatchObject({ available: true, offerId: expect.stringMatching(/^owner:/) });
      expect(faceOffOffer("tester", { rootDir, doors: [] })).toMatchObject({ available: true });
    });

    it("is used up by the face-off it opened, and her earned one is still hers afterwards", () => {
      const rootDir = rootWithChild(), notFull = [door("spelling", 2)];
      const { offerId } = grantFaceOff("tester", { nowIso: "2027-01-08T23:00:00.000Z" }) as { offerId: string };
      expect(recordFaceOff("tester", { offerId, challengerId: "hikari", winnerId: "hikari", stars: { current: 1, challenger: 3 } }, { rootDir, doors: notFull })).toEqual({ ok: true, changed: true, companionId: "hikari" });
      expect(faceOffOffer("tester", { rootDir, doors: notFull })).toMatchObject({ available: false, reason: "bar_not_full" });
      expect(faceOffOffer("tester", { rootDir, doors: fullBar })).toMatchObject({ available: true, offerId: "bar:math@2027-01-15|spelling@2027-01-15" });
    });

    it("granting twice the same day is one grant", () => {
      rootWithChild();
      const first = grantFaceOff("tester", { nowIso: "2027-01-08T23:00:00.000Z" }), second = grantFaceOff("tester", { nowIso: "2027-01-08T23:30:00.000Z" });
      expect(second).toMatchObject({ ok: true, offerId: (first as { offerId: string }).offerId });
    });

    it("her earned face-off comes first when both are there", () => {
      const rootDir = rootWithChild();
      grantFaceOff("tester", { nowIso: "2027-01-08T23:00:00.000Z" });
      expect(faceOffOffer("tester", { rootDir, doors: fullBar }).offerId).toBe("bar:math@2027-01-15|spelling@2027-01-15");
    });
  });
});
