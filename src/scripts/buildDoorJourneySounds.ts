/**
 * Record the sound effects for the trip from a subject door to her board (ElevenLabs sound generation).
 *
 *   npx tsx src/scripts/buildDoorJourneySounds.ts --out <folder> --count 3             (candidates for every sound)
 *   npx tsx src/scripts/buildDoorJourneySounds.ts --out <folder> --count 2 --only land (candidates for one sound)
 *   npx tsx src/scripts/buildDoorJourneySounds.ts --dry                                (print the prompts, spend nothing)
 *
 * Needs ELEVENLABS_API_KEY (set DOTENV_CONFIG_PATH to use an .env outside this folder). Each candidate is one paid
 * generation, so a run is capped. The sound model answers differently every time: the same prompts give sounds of the
 * same kind, not the same files. The chosen takes are cut and levelled by scripts/masterDoorJourneySounds.sh.
 */
import "dotenv/config";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const MAX_GENERATIONS_PER_RUN = 30;

/** Every musical sound asks for the same key, so the flight resolves into the landing. */
const KEY = "in C major";
const STYLE = "warm playful children's storybook magic, acoustic and organic, clean studio recording, no voices, no words, no music beat";

interface Prompt { text: string; seconds: number; influence: number; loop?: boolean }
const PROMPTS: Record<string, Prompt> = {
  latch: { seconds: 0.8, influence: 0.6, text: `Chunky old wooden door latch and brass handle clicking open once, satisfying tactile clunk, close up, starts immediately, ${STYLE}` },
  open: { seconds: 2, influence: 0.5, text: `Wooden storybook door swings open with a whoosh of air and a soft low friendly creak, then a sparkling cascade of tiny bells ${KEY} shimmers and rings on, ${STYLE}` },
  // A loop, because the flight is held for as long as her board takes.
  flight: { seconds: 12, influence: 0.45, loop: true, text: `Seamless magical bed: endlessly swirling harp arpeggios and shimmering celesta over a warm steady sustained string chord ${KEY}, floating with wonder, constant level from start to finish, no ending, ${STYLE}` },
  land: { seconds: 4.5, influence: 0.5, text: `Joyful magical arrival: one soft padded thump, then bright harp and celesta chimes bloom on a ${KEY} chord and ring out with a long natural fading tail, ${STYLE}` },
  "land-quiet": { seconds: 3, influence: 0.5, text: `Gentle settle: a soft low marimba note and a quiet warm kalimba chord ${KEY}, calm and cosy like a blanket, fading away slowly, ${STYLE}` },
  "path-pop": { seconds: 0.7, influence: 0.6, text: `One single bright kalimba pluck on the note C with a tiny bubble pop at the start, short and cute, loud and clear, starts immediately, ${STYLE}` },
};

async function generate(prompt: Prompt, out: string): Promise<void> {
  const response = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ text: prompt.text, duration_seconds: prompt.seconds, prompt_influence: prompt.influence, ...(prompt.loop ? { loop: true } : {}) }),
  });
  if (!response.ok) throw new Error(`ElevenLabs ${response.status}: ${(await response.text()).slice(0, 200)}`);
  writeFileSync(out, Buffer.from(await response.arrayBuffer()));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const index = args.indexOf(`--${name}`); return index >= 0 ? args[index + 1] : undefined; };
  const only = flag("only");
  if (only && !PROMPTS[only]) throw new Error(`No sound "${only}" (have: ${Object.keys(PROMPTS).join(", ")})`);
  const names = only ? [only] : Object.keys(PROMPTS);
  const count = Number(flag("count") ?? 1);
  if (!Number.isInteger(count) || count < 1) throw new Error("--count must be a whole number, 1 or more");
  for (const name of names) console.log(` 🎮 [door-journey-sounds] [prompt] ${name} ${PROMPTS[name].seconds}s "${PROMPTS[name].text}"`);
  if (args.includes("--dry")) return;
  const total = names.length * count;
  if (total > MAX_GENERATIONS_PER_RUN) throw new Error(`${total} generations is over the cap of ${MAX_GENERATIONS_PER_RUN}`);
  const out = flag("out");
  if (!out) throw new Error("--out <folder> is required");
  if (!process.env.ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set");
  const dir = resolve(process.cwd(), out);
  mkdirSync(dir, { recursive: true });
  let failed = 0;
  for (const name of names) {
    // Never record over an earlier take: each one was paid for.
    let take = 1;
    for (let made = 0; made < count; made += 1) {
      while (existsSync(join(dir, `${name}-${take}.mp3`))) take += 1;
      const file = join(dir, `${name}-${take}.mp3`);
      try { await generate(PROMPTS[name], file); console.log(` 🎮 [door-journey-sounds] [generate] [saved] ${file}`); }
      catch (error) { failed += 1; console.error(` 🎮 [door-journey-sounds] [generate] [failed] ${name}`, error); break; }
    }
  }
  console.log(` 🎮 [door-journey-sounds] [done] requested=${total} failed=${failed}`);
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(" 🎮 [door-journey-sounds] [build] [failed]", error);
  process.exit(1);
});
