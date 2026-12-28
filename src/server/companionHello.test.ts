import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * Human-caught 2026-12-28 (parent): hellos on calls and at the doors ran 40 to 87 words. No line told her to report news,
 * but her prompt carried the same few life items on every turn, the call note pointed at them, and the door hello carried
 * every door, star and prize. Logs hold the words and flag nothing; the lab never read a greeting beside what fed it.
 * These run on every character: a hello carries who she is and the child, and the rest is one lookUp or one turn away.
 */
vi.mock("../profiles/childChart", () => ({
  getChildChart: () => ({ identity: { displayName: "Juno", ttsName: "Juno" }, childVoice: { favorites: [], aboutHer: null }, learningCycle: undefined, homework: {} }),
}));
import { companionLifeMarkdown, companionPersonaMarkdown } from "../companions/loader";
import { buildCallMomentTurn, CHILD_ARRIVED } from "./companionCallMoment";
import { lookUpForCompanion } from "./companionCoreTools";
import { LOOK_UP_DESCRIPTION } from "./companionCoreToolSpec";
import { normalizeScreenReport } from "./screenReport";
import { buildContextStartGreeting } from "./session-bootstrap";
import { buildActivityCompanionContext } from "./urgentLearningSupport";

const folder = path.join(process.cwd(), "src/prompts/companions");
const ids = fs.readdirSync(folder).filter((id) => fs.existsSync(path.join(folder, id, "personality.md")));

describe.each(ids)("%s", (id) => {
  const page = fs.readFileSync(path.join(folder, id, "personality.md"), "utf8");
  const life = page.match(/## Her life\n+([\s\S]*?)\n+(?=## )/)![1].trim();

  it("does not carry her life items on every turn", () => {
    expect(companionPersonaMarkdown(id)).not.toContain(life);
    expect(companionPersonaMarkdown(id)).not.toContain("In her voice");
    expect(companionPersonaMarkdown(id)).toContain("## When the child has an idea");
  });

  it("finds them when the child asks about her", () => {
    expect(companionLifeMarkdown(id)).toContain(life);
    const place = { childId: "lab-juno", companionId: id, surface: "call", heardBy: "call", persist: false } as const;
    expect(lookUpForCompanion(place, { what: "your_life" })).toContain(life);
  });
});

it("tells her that her own life is there to look up when the child asks about her", () => {
  expect(LOOK_UP_DESCRIPTION).toMatch(/your_life \([^)]*asks about you/);
});

it("the call note does not point her at her own life", () => {
  expect(buildCallMomentTurn({ moment: "opening" })).not.toMatch(/your own life/i);
});

describe("the hello at her doors", () => {
  const screenReport = normalizeScreenReport({ screen: "hallway", tutor: { stage: "door", door: "glowing", spellingDoor: "glowing" } });
  const context = (arriving?: boolean) => buildActivityCompanionContext({ childId: "lab-juno", companionId: "Elli", presence: "summoned", snapshot: null, screenReport, arriving });

  it("says where she is, without the state of every door", () => {
    expect(context(true)).toContain("Her subject doors are showing");
    expect(context(true)).not.toMatch(/glowing|star to earn/i);
  });

  it("has every door's state again from the child's first words on", () => {
    expect(context()).toMatch(/glowing, a tutor visit is ready/);
    expect(context()).toMatch(/star to earn now/);
  });

  it("knows an arrival by the one note both sides share", () => {
    expect(buildContextStartGreeting({})).toBe(CHILD_ARRIVED);
  });
});
