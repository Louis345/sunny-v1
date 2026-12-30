import * as fs from "fs";
import * as path from "path";
import { getTimeBasedGreeting } from "../utils/timeBasedGreeting";
import { CompanionRegistry } from "../prompts/companions/registry";

const DIR = path.resolve(__dirname, "..");

/** Shared companion rules — prepended before every per-companion markdown at assembly time. */
const COMPANION_BASE_RELATIVE = "souls/companion-base.md";

function read(relativePath: string): string {
  return fs.readFileSync(path.resolve(DIR, relativePath), "utf-8");
}

/** Markdown body of `src/souls/companion-base.md` (trimmed). Empty if missing. */
export function readCompanionBaseMarkdown(): string {
  const basePath = path.resolve(DIR, COMPANION_BASE_RELATIVE);
  if (!fs.existsSync(basePath)) return "";
  return fs.readFileSync(basePath, "utf-8").trim();
}

/**
 * Assembled companion markdown for prompts: **base** (`companion-base.md`) then **individual**
 * (`relativeToSrc` under `src/`). Use for any companion path — no per-id branching here.
 */
export function readCompanionSoulMarkdown(relativeToSrc: string): string {
  const base = readCompanionBaseMarkdown();
  const individual = read(relativeToSrc).trim();
  if (!base) return individual;
  return `${base}\n\n${individual}`;
}

/** Resolve `CompanionConfig.markdownPath` (absolute under `src/`) to base + individual markdown. */
export function readCompanionSoulMarkdownFromAbsolute(absMarkdownPath: string): string {
  const resolved = path.resolve(absMarkdownPath);
  const rel = path.relative(DIR, resolved);
  if (rel.startsWith("..")) {
    throw new Error(
      `Companion markdown must live under src/: ${absMarkdownPath}`,
    );
  }
  return readCompanionSoulMarkdown(rel);
}

function parseField(md: string, heading: string): string {
  const regex = new RegExp(
    `^## ${heading}\\s*\\n([\\s\\S]*?)(?=\\n## |$)`,
    "m",
  );
  const match = md.match(regex);
  return match ? match[1].trim() : "";
}

function parseMeta(md: string, key: string): string {
  const regex = new RegExp(`^- ${key}:\\s*(.+)$`, "m");
  const match = md.match(regex);
  return match ? match[1].trim() : "";
}

export interface CompanionConfig {
  name: string;
  childName: string;
  voiceId: string;
  emoji: string;
  /** Set in session-bootstrap to the full system prompt; empty from `loadCompanion`. */
  systemPrompt: string;
  openingLine: string;
  goodbye: string;
  markdownPath: string;
  /** Names that wake this companion while she is collapsed: her name, then misheard spellings. */
  wakeNames: string[];
}

export type ChildName = "Ila" | "Reina" | "creator";

function loadCompanion(
  companionFile: string,
  voiceEnvKey: string,
  voiceFallback: string,
): CompanionConfig {
  const markdownPath = path.resolve(DIR, companionFile);
  const companionMd = read(companionFile);

  const name = parseMeta(companionMd, "Name");
  const childName = parseMeta(companionMd, "Child").replace(/\s*\(.*\)/, "");
  const emoji = parseMeta(companionMd, "Emoji");
  const wakeNames = [...new Set([name, ...parseMeta(companionMd, "Wake names").split(",")]
    .map((wakeName) => wakeName.trim())
    .filter(Boolean))];
  const voiceId = process.env[voiceEnvKey] || voiceFallback;

  const openingLine = getTimeBasedGreeting(childName);
  const goodbye = parseField(companionMd, "Goodbye");

  return {
    name,
    childName,
    voiceId,
    emoji,
    // Assembled by buildSessionPrompt / buildDiagPrompt in session-bootstrap.ts
    systemPrompt: "",
    openingLine,
    goodbye,
    markdownPath,
    wakeNames,
  };
}

export const ELLI = loadCompanion(
  "companions/elli.md",
  "ELEVENLABS_VOICE_ID_ILA",
  "MF3mGyEYCl7XYWbV9V6O",
);

export const MATILDA = loadCompanion(
  "companions/matilda.md",
  "ELEVENLABS_VOICE_ID_REINA",
  // Default: Gigi (premade) — bubbly/animation; override with ELEVENLABS_VOICE_ID_REINA
  "jBpfuIE2acCO8z3wKNLl",
);

/** Diagnostics / creator kiosk — Elli-class tools, Charlotte label + voice (diag TTS path). */
export const CHARLOTTE_CREATOR: CompanionConfig = {
  ...ELLI,
  name: "Charlotte",
  wakeNames: ["Charlotte"],
  childName: "creator",
};

/** Every companion the live session can run, by the id her chart uses. */
const SESSION_COMPANIONS: Record<string, CompanionConfig> = { elli: ELLI, matilda: MATILDA, creator: CHARLOTTE_CREATOR };

/** Any other companion in the registry, as the live session needs her: her own name, voice and personality file. */
function registryCompanion(id: string, childName: string): CompanionConfig | null {
  const definition = CompanionRegistry.getAll().find((companion) => companion.id === id);
  if (!definition) return null;
  return {
    name: definition.name, childName, voiceId: definition.voiceId, emoji: "✨", systemPrompt: "",
    openingLine: getTimeBasedGreeting(childName), goodbye: "",
    markdownPath: path.resolve(DIR, `prompts/companions/${id}/personality.md`), wakeNames: [definition.name],
  };
}

/** The children call companions by each other's names (Reina has said "Ellie" to Matilda), so any companion name wakes the active one. */
export const COMPANION_WAKE_NAMES: readonly string[] = [
  ...new Set(Object.values(SESSION_COMPANIONS).flatMap((companion) => companion.wakeNames)),
];

/**
 * The names that wake her companion in this session: the shared names above plus the active companion's own. Other
 * registry companions' names are left out on purpose: some are everyday words a child says in the room.
 */
export function wakeNamesFor(companion: Pick<CompanionConfig, "wakeNames">): readonly string[] {
  return [...new Set([...COMPANION_WAKE_NAMES, ...companion.wakeNames])];
}

/**
 * The live session's companion is the one her chart names (Law 12), never one fixed to the child's name: any companion
 * in the registry. An id nobody knows degrades to Elli, so her session still starts.
 */
export function companionForSession(childName: ChildName, chartCompanionId: string | (() => string)): CompanionConfig {
  let id = "";
  try { id = (typeof chartCompanionId === "function" ? chartCompanionId() : chartCompanionId).trim().toLowerCase(); }
  catch (error) { console.warn(`  🎮 [companion] [session] [chart-unreadable] child=${childName} using=elli`, error); } // her session still starts
  const known = SESSION_COMPANIONS[id] ?? registryCompanion(id, childName);
  if (!known) console.warn(`  🎮 [companion] [session] [unknown-id] child=${childName} chartCompanion=${id || "none"} using=elli`);
  return { ...(known ?? ELLI), childName };
}

function readUnderSrcIfPresent(relativePath: string): string {
  const absolute = path.resolve(DIR, relativePath);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, "utf-8").trim() : "";
}

/**
 * Her one persona, the same on every surface (board, activity, video call, showroom): the shared base, her identity
 * sheet when she has one, and her personality. What is on her screen and which tools she has belong to the surface.
 * Her life items are left out: carried every turn, the same few were read out as news at every hello (2026-12-28).
 */
export function companionPersonaMarkdown(companionId: string): string {
  const id = companionId.trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(id)) return readCompanionBaseMarkdown();
  return [
    readCompanionBaseMarkdown(),
    readUnderSrcIfPresent(`companions/${id}.md`),
    readUnderSrcIfPresent(`prompts/companions/${id}/personality.md`).replace(HER_LIFE, "").trim(),
  ].filter(Boolean).join("\n\n");
}

/** The parts of her page about her own days: the life section, and the example line, which is one of its items. */
const HER_LIFE = /^## Her life\n[\s\S]*?(?=^## |^In her voice)|^In her voice.*$\n?/gm;

/** Her own projects, pets and running jokes, for when the child asks about her (lookUp your_life). */
export function companionLifeMarkdown(companionId: string): string {
  const id = companionId.trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(id)) return "";
  return (readUnderSrcIfPresent(`prompts/companions/${id}/personality.md`).match(HER_LIFE) ?? []).map((part) => part.trim()).join("\n\n");
}
