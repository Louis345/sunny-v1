/** What the model is told about lookUp and note (no runtime imports, so prompt and doc builders can read it). */
import { z } from "zod";
import { PRODUCT_ISSUE_SEVERITIES } from "../engine/productIssues";

export const LOOK_UP_TOOL = "lookUp";
export const NOTE_TOOL = "note";

const LOOK_UP_WHATS = ["her_words", "pets", "schoolwork", "tutor_plan", "test_goal", "your_life"] as const;
const NOTE_KINDS = ["about_her", "sunny_problem", "name_she_gave_me", "side_talk", "test_date_she_gave"] as const;

/** What each `what` reads: the one source for the tool description and the per-turn line (Part 6). */
export const LOOK_UP_WHAT_HELP: Record<(typeof LOOK_UP_WHATS)[number], string> = {
  her_words: "what she told you or any of her companions, anywhere; add a query word to search",
  pets: "her pets and their names",
  schoolwork: "what she played and tried today, her pace, and her graded school results",
  tutor_plan: "what her tutor is trying and why",
  test_goal: "her school tests, their dates, and how her words or problems have gone",
  your_life: "your own projects, pets and running jokes, for when she asks about you",
};
const lookUpWhatList = () => (Object.entries(LOOK_UP_WHAT_HELP) as Array<[string, string]>).map(([what, help]) => `${what} (${help})`).join(", ");

export const LOOK_UP_DESCRIPTION =
  `Look something up in her records, or in your own life. Speak to her first, then look things up when it helps. what: ${lookUpWhatList()}. Returns short facts, or nothing found.`;

/** The one line each board turn carries so she knows the work detail exists (Part 6: it is no longer pushed). */
export function lookUpContextLine(): string {
  return `[What you can look up] Not in this turn, but one ${LOOK_UP_TOOL} away when it matters: ${Object.keys(LOOK_UP_WHAT_HELP).join(", ")}.`;
}
export const NOTE_DESCRIPTION =
  "Keep something you noticed, or a problem she reports. Speak to her first, then note it. Never a survey. kind: about_her (a feeling, a like, something she shared; a feeling she shares is about her, not about a game), sunny_problem (a Sunny bug, a confusing screen, lag, content that does not match), name_she_gave_me (a nickname or a role she gave you), side_talk (keep time on a side conversation: text says what it is about, minutes how long; minutes 0 ends it), test_date_she_gave (on the hallway of subject doors only: a test date Sunny assumed is wrong and she gave the real one; subject and date as YYYY-MM-DD; the result says saved, or the reason it was not).";

export const lookUpInputSchema = z.object({
  what: z.enum(LOOK_UP_WHATS).describe("Which record to read."),
  query: z.string().optional().describe("her_words only: a word or two to search for, like snow or her teacher. Leave it out for the newest."),
});
export const noteInputSchema = z.object({
  kind: z.enum(NOTE_KINDS).describe("What kind of note this is."),
  text: z.string().describe("What you noticed, in your own words. For a name: the name. For side_talk: what the talk is about."),
  herWords: z.string().optional().describe("Her exact words, if she said it."),
  feeling: z.boolean().optional().describe("about_her only: true when it is a feeling she shared."),
  about: z.string().optional().describe("about_her only: a few words naming what it is about (her cat Momo, the school trip). Use the same words when you note the same thing again."),
  role: z.boolean().optional().describe("name_she_gave_me only: true when she cast you as someone (a role), not a nickname."),
  minutes: z.number().optional().describe("side_talk only: how many minutes you mean to give it (0 ends it)."),
  severity: z.enum(PRODUCT_ISSUE_SEVERITIES).optional().describe("sunny_problem only: how much it got in her way."),
  subject: z.string().optional().describe("test_date_she_gave only: the subject, like spelling or math."),
  date: z.string().optional().describe("test_date_she_gave only: the test date she gave, as YYYY-MM-DD."),
});

/** The docs the kiosk prompt lists for these two tools (generateAdventureMapVoiceToolDocs). */
export const CORE_TOOL_DOCS = `### ${LOOK_UP_TOOL}\n${LOOK_UP_DESCRIPTION}\n\n### ${NOTE_TOOL}\n${NOTE_DESCRIPTION}`;
