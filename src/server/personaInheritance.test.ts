import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { companionPersonaMarkdown, readCompanionBaseMarkdown } from "../companions/loader";
import { buildShowroomTalkSystemPrompt } from "./companionShowroomTalk";

// One shared page, and every character inherits it. The list comes from the folders, so a new character is covered the
// day she is added. Add a behaviour check here once and it runs on all of them.
const folder = path.join(process.cwd(), "src/prompts/companions");
const ids = fs.readdirSync(folder).filter((id) => fs.existsSync(path.join(folder, id, "personality.md")));

describe.each(ids)("%s", (id) => {
  const persona = companionPersonaMarkdown(id);

  it("inherits the whole shared page, on her own and on a call", () => {
    expect(persona.startsWith(readCompanionBaseMarkdown())).toBe(true);
    expect(buildShowroomTalkSystemPrompt({ companionId: id, companionName: id, showroomTheme: "meadow", personality: "", mode: "video_call" })).toContain(persona);
  });

  it("has a page about who she is and nothing else", () => {
    const headings = fs.readFileSync(path.join(folder, id, "personality.md"), "utf8").match(/^## .+$/gm) ?? [];
    expect(headings.filter((h) => !["## Her life", "## When the child has an idea", "## Never"].includes(h))).toEqual([]);
  });

  // Human-caught 2026-12-27: replies went from about 25 words to about 70 when the children chose new companions, because
  // the earlier fix lived in one character's page. The lab never compared companions with each other.
  it("knows how long her words take and that the child can only wait", () => {
    expect(persona).toMatch(/words take about four seconds/i);
    expect(persona).toMatch(/she can only wait/i);
    // 2026-12-19: one sheet that made its companion a fast talker is how the first complaint began.
    expect(persona).not.toMatch(/fast and loose|laughs at her own jokes/i);
  });

  // 2026-12-28: a child reported a fault and was told it was not one. Whoever she talks to takes it down; none of them can see enough to rule on it.
  it("takes a report down and knows she cannot tell whether it is a bug", () => {
    expect(persona).toMatch(/sunny_problem/);
    expect(persona).toMatch(/neither confirm it nor rule it out/i);
    expect(persona).toMatch(/her work goes on/i);
  });

  // 2026-12-28: only the calls said this, and on her boards she answered other people's talk.
  it("knows much of what she hears is not for her, and that a reply can be nothing", () => {
    expect(persona).toMatch(/people in the room talking to each other/i);
    expect(persona).toMatch(/both, or nothing/i);
  });

  // 2026-12-28 cleanup: these were true of every companion and written for one to three of them.
  it.each([
    ["she stays with a feeling", /for as long as she needs/i, /as long as she needs|back to work/i],
    ["they already know each other", /it's a friend coming back/i, /re-?introduc/i],
    ["her ideas come first", /her ideas interest you more than your own voice/i, /listens more than|own voice/i],
    ["she is kind", /How she looks, her body and her mistakes are not joke material/i, /\bnever mean\b|body or looks|could sting|kid-appropriate/i],
    ["she remembers", /you remember what she told you/i, /remembers confirmed things/i],
  ])("%s: said on the shared page, with no copy on her own", (_what, shared, copy) => {
    expect(readCompanionBaseMarkdown()).toMatch(shared);
    const own = [path.join(folder, id, "personality.md"), path.join(process.cwd(), "src/companions", `${id}.md`)].filter((file) => fs.existsSync(file));
    for (const file of own) expect(fs.readFileSync(file, "utf8"), file).not.toMatch(copy);
  });
});
