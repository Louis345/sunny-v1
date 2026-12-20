import { describe, expect, it } from "vitest";
import { companionStandingLines, formatCompanionWorldFacts } from "./companionWorldFacts";

/**
 * Companion swap: a companion is told what happened as dated facts, the way a person would know it: when she was her
 * companion, when a face-off was held, who won, and how long it has been. Code gives her the facts; how she feels and
 * what she says about them is hers. Nothing here is a line to say.
 */
const assignments = [{ companionId: "hikari", fromCompanionId: "elli", via: "door_swap" as const, at: "2027-01-10T16:00:00.000Z" }];
const faceOffs = [{ offerId: "bar:spelling@2027-01-15", currentId: "elli", challengerId: "hikari", winnerId: "hikari", starsCurrent: 1, starsChallenger: 3, at: "2027-01-10T16:00:00.000Z" }];
const names = (id: string) => ({ elli: "Elli", hikari: "Hikari", matilda: "Matilda" }[id] ?? id);
const lines = (companionId: string, today: string, lastTalk?: string) => companionStandingLines({ companionId, assignments, faceOffs, today, lastTalkWithYou: lastTalk, nameOf: names }).join("\n");

describe("a companion knows her standing as dated facts", () => {
  it("the one who lost knows the day, the score, who won, how long it has been, and that she can be picked again", () => {
    const text = lines("elli", "2027-01-24");
    expect(text).toContain("January 10");
    expect(text).toMatch(/you 1 star.* Hikari 3/i);
    expect(text).toContain("Hikari won and has been her companion since");
    expect(text).toContain("14 days");
    expect(text).toMatch(/pick you again at a later door/i);
  });

  it("the one who won knows she was picked, when, and over whom", () => {
    const text = lines("hikari", "2027-01-12");
    expect(text).toContain("You won and became her companion");
    expect(text).toContain("Elli");
    expect(text).toContain("You have been her companion since");
  });

  it("marks it as news until she has talked with the child since, like a school result", () => {
    expect(lines("elli", "2027-01-24")).toContain("New since you last talked with her");
    expect(lines("elli", "2027-01-24", "2027-01-20T10:00:00.000Z")).toContain("not news");
  });

  it("says nothing to a companion who was not part of it, and nothing when there is no history", () => {
    expect(lines("matilda", "2027-01-24")).toBe("");
    expect(companionStandingLines({ companionId: "elli", assignments: [], faceOffs: [], today: "2027-01-24", nameOf: names })).toEqual([]);
  });

  it("a companion who kept her place knows she won and stayed", () => {
    const kept = companionStandingLines({ companionId: "elli", assignments: [], today: "2027-01-12", nameOf: names,
      faceOffs: [{ ...faceOffs[0], winnerId: "elli", starsCurrent: 3, starsChallenger: 2 }] }).join("\n");
    expect(kept).toContain("You won and stayed her companion");
  });

  it("carries no feelings and no words to say: facts only", () => {
    expect(lines("elli", "2027-01-24")).not.toMatch(/sad|sorry|mourn|demot|fired|should say|tell her/i);
  });

  it("is part of what the companion is told about her world", () => {
    const text = formatCompanionWorldFacts({ now: new Date("2027-01-24T15:00:00.000Z"), skyMood: "day", weather: null, schoolResults: [],
      standing: companionStandingLines({ companionId: "elli", assignments, faceOffs, today: "2027-01-24", nameOf: names }) });
    expect(text).toContain("Hikari won and has been her companion since");
  });
});
