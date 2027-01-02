import { describe, expect, it, vi } from "vitest";
import { faceOffFacts, faceOffLine, faceOffTeachItem, voiceFor, type FaceOffMoment } from "./faceOffLines";
import { CompanionRegistry } from "../prompts/companions/registry";

/**
 * Companion swap: what a companion is handed for one moment of the face-off. Code hands her facts; the words are hers
 * (Organic first). So these facts must be true and complete, and must never contain a line to say or how to feel.
 */
const base = { role: "current" as const, opponentName: "Hikari", stars: { mine: 1, theirs: 3 } };
const facts = (moment: FaceOffMoment, extra: Record<string, unknown> = {}) => faceOffFacts(moment, { ...base, ...extra }) ?? "";

describe("the facts a companion is handed in a face-off", () => {
  it("opening: the companion is told her place is at stake, the challenger that she was picked", () => {
    expect(facts("opening")).toMatch(/your place with her is at stake/i);
    expect(facts("opening")).toContain("Hikari");
    expect(facts("opening", { role: "challenger", opponentName: "Elli" })).toMatch(/she picked you as the challenger/i);
  });

  it("teach: the item comes from her own homework, with the answer the companion must get right", () => {
    const text = facts("teach", { teach: { subject: "spelling", title: "Week 12 words", target: "because" } });
    expect(text).toContain("because");
    expect(text).toMatch(/from her own homework/i);
    expect(text).toMatch(/must be correct/i);
    expect(faceOffFacts("teach", base)).toBeNull(); // nothing to teach: the round is skipped, never invented
  });

  it("language: says which language, and that she hears it at home when her chart says so", () => {
    expect(facts("language", { language: "ja" })).toMatch(/in Japanese/);
    expect(facts("language", { language: "ja", speaksAtHome: true })).toMatch(/hears it at home/i);
    expect(faceOffFacts("language", base)).toBeNull();
  });

  it("answer: carries her own question, quoted as data", () => {
    expect(facts("answer", { question: "What is your favourite animal?" })).toContain('"What is your favourite animal?"');
    expect(faceOffFacts("answer", base)).toBeNull();
  });

  it("answer: it is the round about her, and what the companion does not know she must not make up", () => {
    const text = facts("answer", { question: "What is my favourite colour?" });
    expect(text).toMatch(/who knows her best/i);
    expect(text).toMatch(/do not know it/i);
  });

  // 2027-01-01: two kiosk battles were read back. Both companions taught the same word with the same joke, because each
  // one wrote her line without knowing what the other had just said out loud in front of the child.
  it("the second to speak knows what the first one just said", () => {
    for (const [moment, extra] of [["opening", {}], ["why", {}], ["teach", { teach: { subject: "spelling", title: "Week 12 words", target: "garden" } }], ["language", { language: "ja" }]] as const) {
      expect(facts(moment, { ...extra, justSaid: 'A garden is a "guard" for flowers.' }), moment).toContain(JSON.stringify('A garden is a "guard" for flowers.'));
      expect(facts(moment, extra), moment).not.toMatch(/just before you/i);
    }
  });

  it("answer: a companion never gets the other one's answer, or the round would not show who knows her", () => {
    expect(facts("answer", { question: "What do I love?", justSaid: "You love kites." })).not.toContain("kites");
  });

  it("told: she gave the real answer herself, in her own words, and it is not a guess", () => {
    const text = facts("told", { question: "What color is my kite?", told: "It is green" });
    expect(text).toContain('"What color is my kite?"'); expect(text).toContain('"It is green"');
    expect(faceOffFacts("told", { ...base, question: "What color is my kite?" })).toBeNull(); // she told nothing: nobody reacts
  });

  it("invite: she is told how the last round works, so a child who does not read knows what to do", () => {
    expect(facts("invite")).toMatch(/questions about herself/i);
    expect(facts("invite")).toMatch(/five stars/i);
  });

  it("the result: the stars, who is her companion now, and that it is not forever", () => {
    const lost = facts("lost");
    expect(lost).toMatch(/1 star/); expect(lost).toMatch(/Hikari 3/);
    expect(lost).toMatch(/Hikari is her companion from today/i);
    expect(lost).toMatch(/pick you again at a later door/i);
    expect(facts("won", { role: "challenger", opponentName: "Elli", stars: { mine: 3, theirs: 1 } })).toMatch(/you are her companion from today/i);
    expect(facts("won", { stars: { mine: 3, theirs: 1 } })).toMatch(/you stay her companion/i);
  });

  it("never hands her a line to say or a feeling to have", () => {
    for (const moment of ["opening", "why", "invite", "won", "lost"] as const) expect(facts(moment)).not.toMatch(/say ["“]|you feel|be sad|sorry|plead|beg\b|demot|fired/i);
  });
});

describe("what is taught comes from her chart", () => {
  it("picks a target from her current homework, the same one all day", () => {
    const chart = { learningCycle: { domain: "spelling", assignment: { title: "Week 12 words", targets: ["garden", "planet", "because"] } } };
    const first = faceOffTeachItem(chart, "2027-01-10");
    expect(first).toMatchObject({ subject: "spelling", title: "Week 12 words" });
    expect(["garden", "planet", "because"]).toContain(first?.target);
    expect(faceOffTeachItem(chart, "2027-01-10")).toEqual(first);
  });

  it("has nothing to teach when she has no homework", () => {
    expect(faceOffTeachItem({ learningCycle: null }, "2027-01-10")).toBeNull();
  });
});

describe("one companion's line", () => {
  const input = { childId: "tester", companionId: "hikari", moment: "why" as const, context: { role: "challenger" as const, opponentName: "Elli" } };

  it("gives her own model her persona and the facts, and her own voice the words", async () => {
    const write = vi.fn(async () => "I listen first."), voice = vi.fn(async () => Buffer.from([1, 2, 3]));
    const line = await faceOffLine(input, { write, voice, about: () => "Who you are talking to: a child." });
    expect(line).toEqual({ text: "I listen first.", audio: Buffer.from([1, 2, 3]) });
    const [system, prompt] = write.mock.calls[0] as unknown as [string, string];
    expect(system).toContain("Hikari");
    expect(system).toContain("Who you are talking to: a child.");
    expect(prompt).toContain("Why pick me?");
    expect(voice).toHaveBeenCalledWith("hikari", "I listen first.", undefined);
  });

  it("speaks a language round in that language", async () => {
    const voice = vi.fn(async () => Buffer.from([1]));
    await faceOffLine({ ...input, moment: "language", context: { ...input.context, language: "ja" } }, { write: async () => "こんにちは", voice, about: () => "" });
    expect(voice).toHaveBeenCalledWith("hikari", "こんにちは", "ja");
  });

  it("refuses when the moment has no facts or she says nothing, and never invents a line", async () => {
    const voice = vi.fn(async () => Buffer.from([1]));
    await expect(faceOffLine({ ...input, moment: "teach" }, { write: async () => "x", voice, about: () => "" })).rejects.toThrow(/no facts/);
    await expect(faceOffLine(input, { write: async () => "  ", voice, about: () => "" })).rejects.toThrow(/said nothing/);
    expect(voice).not.toHaveBeenCalled();
  });
});

describe("a companion's voice in another language", () => {
  const own = { voiceId: "her-own", voiceModelId: "eleven_multilingual_v2" };

  it("is her own voice in her own language", () => {
    expect(voiceFor(own, undefined)).toEqual({ voiceId: "her-own", modelId: "eleven_multilingual_v2" });
  });

  it("is her native voice for that language when she has one, so a bilingual child hears it right", () => {
    expect(voiceFor({ ...own, languageVoices: { ja: "her-japanese" } }, "ja")).toEqual({ voiceId: "her-japanese", modelId: "eleven_multilingual_v2" });
  });

  it("falls back to her own voice, told the language, when she has none for it", () => {
    expect(voiceFor(own, "ja")).toMatchObject({ voiceId: "her-own", languageCode: "ja" });
    expect(voiceFor({ ...own, languageVoices: { ja: "her-japanese" } }, "es")).toMatchObject({ voiceId: "her-own", languageCode: "es" });
  });

  it("no two of the main companions share a Japanese voice, so she can tell them apart in a face-off", () => {
    const japanese = ["elli", "matilda", "hikari", "melty"].map((id) => CompanionRegistry.getById(id).languageVoices?.ja);
    expect(japanese.every(Boolean)).toBe(true);
    expect(new Set(japanese).size).toBe(japanese.length);
  });
});
