import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import * as talk from "./companionShowroomTalk";
import { companionPersonaMarkdown } from "../companions/loader";

// Her persona (12/16: in every call prompt) is her own voice; the checks below are on the text code adds around it.
const withoutPersona = (prompt: string, id: string) => prompt.replace(companionPersonaMarkdown(id), "");

// Owner 2026-11-24 (prompt sweep): "I don't like this heavy-handed... it should be fun." On a call the companion is
// her persona plus the facts of the moment. Code decided her opinion of a store item ("Code-owned companion verdict…
// keep the strength of the spoken opinion equal"), and a regex guard rejected and re-asked her speech.

const closetFacts = { screen: "store" as const, coins: 40, wearing: { clothes: null, head: null }, tryingOn: ["Sky Ribbon Dress"],
  wish: { name: "Star Clip", colour: "#ffe066", tier: "common", price: 30 },
  items: [{ name: "Sky Ribbon Dress", slot: "clothes" as const, colour: "#9fd8ff", tier: "rare", price: 30, owned: false, styleTags: ["pastel", "ribbons"] }] };

it("the store gives her the item's facts and lets her persona decide what she thinks of it", () => {
  const prompt = talk.buildShowroomTalkSystemPrompt({ companionId: "matilda", companionName: "Matilda", showroomTheme: "aurora", personality: "",
    mode: "video_call", closetFacts, shoppingEvent: { type: "item_reviewed", itemId: "sky-ribbon-dress" } } as never);
  expect(prompt).toContain("Sky Ribbon Dress");
  expect(prompt).toContain("pastel, ribbons");
  expect(prompt).not.toMatch(/verdict|opinion reasons|preference_match/i);
  // No mood line: moods were hash-picked by code, never hers (owner, 2026-12-06).
  expect(prompt).not.toMatch(/mood/i);
  expect(withoutPersona(prompt, "matilda")).not.toMatch(/\b(Always|Never|Do not|Celebrate|thank them)\b/);
  // Kept: the child controls spending and is never pressured (child safety).
  expect(prompt).toMatch(/The child controls spending/);
});

it("no code checks or re-asks what she says in the store", () => {
  expect((talk as Record<string, unknown>).evaluateShoppingSpeech).toBeUndefined();
  const routes = fs.readFileSync(path.join(process.cwd(), "src/server/routes.ts"), "utf8");
  expect(routes).not.toMatch(/shopping speech guard|evaluateShoppingSpeech/);
});

it("the call prompt, the live-talk facts and call moments state facts, not rules", async () => {
  const { COMPANION_SPOKEN_TURN_PROMPT, companionAbilitiesLine } = await import("./companionTurnTaking");
  const { buildCallMomentTurn } = await import("./companionCallMoment");
  const rule = /\b(never|always|do not|don't|must|keep it short|warmly|in your own words|follow (her|their) lead)\b/i;
  const prompts = [
    ...[talk.buildShowroomTalkSystemPrompt({ companionId: "elli", companionName: "Elli", showroomTheme: "meadow", personality: "", mode: "video_call",
      callSource: "game_reward", relationshipState: "earned_reward", callClock: { event: "time_up", minutesLeft: 0, coins: 10, price: 5, minutes: 1 } } as never),
    talk.buildShowroomTalkSystemPrompt({ companionId: "elli", companionName: "Elli", showroomTheme: "meadow", personality: "", mode: "showroom",
      callSource: "showroom", relationshipState: "previewing", conversationIntent: "repeat_after" } as never)].map(prompt => withoutPersona(prompt, "elli")),
    COMPANION_SPOKEN_TURN_PROMPT, companionAbilitiesLine(["companionAct"]),
    ...(["showroom_intro", "showroom_plead", "opening", "goodbye"] as const).map(moment => buildCallMomentTurn({ moment } as never)),
  ];
  for (const prompt of prompts) expect(prompt).not.toMatch(rule);
});

// Reward goals (owner, 2026-12-02): a goal item (the kimono set) reaches the companion as facts: locked until her own
// work unlocks it, then its price against her coins. Its persona decides what to say.
it("a locked goal item reaches the companion as one line of facts", () => {
  const prompt = talk.buildShowroomTalkSystemPrompt({ companionId: "elli", companionName: "Elli", showroomTheme: "meadow", personality: "", mode: "video_call",
    closetFacts: { ...closetFacts, coins: 320, items: [{ name: "Sakura Kimono", slot: "clothes", colour: "#ffb7d5", tier: "legendary", price: 1500, owned: false, styleTags: ["kimono"], locked: true }] } } as never);
  const line = prompt.split("\n").find(row => row.includes("Sakura Kimono"))!;
  expect(line).toBe("- Sakura Kimono | clothes | #ffb7d5 | legendary | 1500 coins | not owned | kimono | locked: unlocked by the child's own work first, then bought with coins");
  expect(line).not.toMatch(/\b(never|always|do not|don't|must|say|tell her)\b/i);
  expect(prompt).toContain("The child's coins (her real saved coins): 320.");
});
