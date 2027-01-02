import { anthropic } from "@ai-sdk/anthropic";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { generateText } from "ai";
import { companionLifeMarkdown, companionPersonaMarkdown } from "../companions/loader";
import { getChildChart } from "../profiles/childChart";
import { CompanionRegistry } from "../prompts/companions/registry";
import { formatCompanionChildFacts, readCompanionChildFacts } from "./companionChildFacts";
import { companionWorldLines } from "./companionWorldFacts";
import { pronounceForTts } from "./ttsPronunciation";
import { noteVoiceUsage } from "./usageLedger";

/**
 * What a companion is handed for one moment of a face-off, and her own line for it (companion swap). Code hands her
 * true facts; the words are hers (Organic first). Nothing here is a line to say or a feeling to have.
 */
export type FaceOffMoment = "opening" | "why" | "teach" | "language" | "invite" | "answer" | "told" | "won" | "lost";
export type TeachItem = { subject: string; title: string; target: string };
export type FaceOffLineContext = {
  role: "current" | "challenger"; opponentName: string;
  teach?: TeachItem; language?: string; speaksAtHome?: boolean; question?: string;
  /** What she told them herself after her question. */
  told?: string;
  /** What the other one said just before, out loud. Never used for "answer": each must show what she knows herself. */
  justSaid?: string; stars?: { mine: number; theirs: number };
};
const LANGUAGE_NAMES: Record<string, string> = { ja: "Japanese", es: "Spanish", fr: "French", ko: "Korean", zh: "Chinese" };
const starWord = (count: number) => `${count} star${count === 1 ? "" : "s"}`;
const quoted = (text: string) => JSON.stringify(text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 600));

/** What the second to speak heard a moment ago. */
const heardJustNow = (moment: FaceOffMoment, { justSaid, opponentName }: FaceOffLineContext) =>
  justSaid?.trim() && (["opening", "why", "teach", "language"] as FaceOffMoment[]).includes(moment) ? ` ${opponentName} spoke just before you, and you both heard her say: ${quoted(justSaid)}` : "";

/** The facts of one moment, and what the other one just said; null when the moment cannot be held (nothing to teach, no language, no question). */
export function faceOffFacts(moment: FaceOffMoment, context: FaceOffLineContext): string | null {
  const facts = momentFacts(moment, context);
  return facts && facts + heardJustNow(moment, context);
}

function momentFacts(moment: FaceOffMoment, context: FaceOffLineContext): string | null {
  const { role, opponentName } = context;
  const setting = `Her own work filled her bar and the big door opened. She is holding a face-off and she is the judge: ${role === "current"
    ? `you, her companion today, against ${opponentName}, the challenger she picked`
    : `her companion today, ${opponentName}, against you`}. Each round she gives one star to the one she liked better.`;
  switch (moment) {
    case "opening":
      return `${setting} ${role === "current" ? "Your place with her is at stake." : "She picked you as the challenger."} This is your moment to speak to her before it starts.`;
    case "why":
      return `${setting} This round is: Why pick me? She has just asked you why she should pick you.`;
    case "teach":
      return context.teach ? `${setting} This round is: Teach me. Teach her this, from her own homework (${context.teach.subject}, ${quoted(context.teach.title)}), in your own way and in a few short sentences: ${quoted(context.teach.target)}. What you teach must be correct. She will judge whose teaching she liked better.` : null;
    case "language": {
      const name = context.language ? LANGUAGE_NAMES[context.language] ?? context.language : null;
      return name ? `${setting} This round is in ${name}: speak to her in ${name}, in natural spoken ${name} a nine-year-old would enjoy.${context.speaksAtHome ? ` She speaks ${name} and hears it at home, so she notices mistakes.` : ""}` : null;
    }
    case "answer":
      return context.question?.trim() ? `${setting} This is the last round: Who knows her best? She asks questions about herself and gives a star to the one who knew her better. She asked: ${quoted(context.question)} What you know about her is above. If the answer is not there, you do not know it, and she will notice a made-up answer.` : null;
    case "told":
      return context.question?.trim() && context.told?.trim() ? `${setting} This is the last round: Who knows her best? She asked: ${quoted(context.question)} You and ${opponentName} both answered. Now she has told you both herself: ${quoted(context.told)} She gives her star after you have spoken.` : null;
    case "invite":
      return `${setting} The last round is starting: Who knows her best? She asks questions about herself, like what she loves or what she is good at. You both answer, and each time she gives a star to the one who knew her better. The first of you to fill five stars wins. She taps the microphone and asks. She does not read this anywhere: you are the one who tells her how it works.`;
    case "won":
    case "lost": {
      const stars = context.stars ?? { mine: 0, theirs: 0 }, score = `She gave you ${starWord(stars.mine)} and ${opponentName} ${stars.theirs}.`;
      if (moment === "won") return `The face-off is over. ${score} ${role === "current" ? `You stay her companion. ${opponentName} goes back with the other companions.` : `You are her companion from today, and you get to teach her. ${opponentName} goes to be with the other companions for now.`}`;
      return `The face-off is over. ${score} ${role === "current" ? `${opponentName} is her companion from today. You go to be with the other companions for now.` : `${opponentName} stays her companion. You go back with the other companions for now.`} It is not forever: she can pick you again at a later door.`;
    }
  }
}

/** What "Teach me" teaches: a target from her current homework, the same one all day. Null when she has none. */
export function faceOffTeachItem(chart: { learningCycle: { domain: string; assignment: { title: string; targets: string[] } } | null }, day: string): TeachItem | null {
  const cycle = chart.learningCycle, targets = cycle?.assignment.targets.filter((target) => target.trim()) ?? [];
  if (!cycle || !targets.length) return null;
  const pick = [...day].reduce((sum, char) => sum + char.charCodeAt(0), 0) % targets.length;
  return { subject: cycle.domain, title: cycle.assignment.title, target: targets[pick] };
}

/** Where she is and how her words reach the child. The facts of the moment come with the request, never from here. */
const SURFACE = `
## Right now
You are behind the big door with her, in a face-off she is judging. Whatever you write is spoken aloud in your own voice,
so write only the words you say: no stage directions, no asterisks, no emoji, no quotation marks. One to three short
sentences unless the facts allow more. The facts below are true and are all you know about this moment; how you feel
about them and what you say is yours.`;

export type FaceOffLineDeps = {
  write(system: string, prompt: string): Promise<string>;
  voice(companionId: string, text: string, language?: string): Promise<Buffer>;
  about(childId: string, companionId: string): string;
};

const MODEL = process.env.SUNNY_COMPANION_TALK_MODEL ?? "claude-sonnet-5";
const LANGUAGE_VOICE_MODEL = process.env.SUNNY_FACE_OFF_LANGUAGE_VOICE ?? "eleven_v4";

/**
 * Which voice speaks her line. In another language she uses her own native voice for it when she has one, because a
 * child who speaks that language hears an accent at once; otherwise her own voice, told which language it is.
 */
export function voiceFor(companion: { voiceId: string; voiceModelId?: string; languageVoices?: Record<string, string> }, language: string | undefined): { voiceId: string; modelId: string; languageCode?: string } {
  const own = { voiceId: companion.voiceId, modelId: companion.voiceModelId ?? "eleven_multilingual_v2" };
  if (!language) return own;
  const native = companion.languageVoices?.[language];
  return native ? { voiceId: native, modelId: "eleven_multilingual_v2" } : { voiceId: companion.voiceId, modelId: LANGUAGE_VOICE_MODEL, languageCode: language };
}

async function bufferOf(audio: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(audio)) return audio;
  const chunks: Buffer[] = [];
  for await (const chunk of audio as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

const liveDeps: FaceOffLineDeps = {
  write: async (system, prompt) => (await generateText({ model: anthropic(MODEL), system, prompt, maxOutputTokens: 260 })).text,
  voice: async (companionId, text, language) => {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) throw new Error("elevenlabs_api_key_missing");
    const companion = CompanionRegistry.getById(companionId), client = new ElevenLabsClient({ apiKey }), spoken = pronounceForTts(text);
    noteVoiceUsage({ kind: "tts", provider: "elevenlabs", characters: spoken.length });
    const chosen = voiceFor(companion, language);
    try { return await bufferOf(await client.textToSpeech.convert(chosen.voiceId, { text: spoken, modelId: chosen.modelId, ...(chosen.languageCode && { languageCode: chosen.languageCode }) })); }
    catch (error) {
      if (!language) throw error;
      // The language voice was refused: she still speaks, in her own voice.
      console.warn(` 🎮 [face-off] [voice] [language-voice-refused] companion=${companionId} language=${language} using=own-voice reason=${error instanceof Error ? error.message : String(error)}`);
      return bufferOf(await client.textToSpeech.convert(companion.voiceId, { text: spoken, modelId: companion.voiceModelId ?? "eleven_multilingual_v2" }));
    }
  },
  about: (childId, companionId) => [formatCompanionChildFacts(readCompanionChildFacts(childId)), companionWorldLines(childId, companionId)].filter(Boolean).join("\n\n"),
};

/** One companion's own line for one moment: her persona and the facts in, her words and her voice out. */
export async function faceOffLine(input: { childId: string; companionId: string; moment: FaceOffMoment; context: FaceOffLineContext }, deps: FaceOffLineDeps = liveDeps): Promise<{ text: string; audio: Buffer }> {
  const facts = faceOffFacts(input.moment, input.context);
  if (!facts) throw new Error(`no facts for moment ${input.moment}`);
  const started = Date.now();
  const system = [companionPersonaMarkdown(input.companionId), companionLifeMarkdown(input.companionId), deps.about(input.childId, input.companionId), SURFACE].filter(Boolean).join("\n\n");
  const text = (await deps.write(system, `Facts:\n${facts}`)).trim();
  if (!text) throw new Error("the companion said nothing");
  const wrote = Date.now();
  const audio = await deps.voice(input.companionId, text, input.moment === "language" ? input.context.language : undefined);
  console.log(` 🎮 [face-off] [line] child=${input.childId} companion=${input.companionId} moment=${input.moment} chars=${text.length} modelMs=${wrote - started} voiceMs=${Date.now() - wrote}`);
  return { text, audio };
}

/** The teaching item and languages her chart gives a face-off: read once by the route for both companions. */
export function faceOffChartContext(childId: string): { teach: TeachItem | null; languages: string[] } {
  const chart = getChildChart(childId);
  const languages = ((chart.demographics as { languages?: unknown } | undefined)?.languages as string[] | undefined)?.filter((code) => typeof code === "string") ?? [];
  return { teach: faceOffTeachItem(chart, new Date().toISOString().slice(0, 10)), languages };
}
