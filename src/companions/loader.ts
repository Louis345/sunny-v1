import * as fs from "fs";
import * as path from "path";
import { getTimeBasedGreeting } from "../utils/timeBasedGreeting";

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
  tracksActiveWord?: boolean;
  usesCanonicalMathProblem?: boolean;
}

export type ChildName = "Ila" | "Reina" | "creator";

function loadCompanion(
  companionFile: string,
  voiceEnvKey: string,
  voiceFallback: string,
  behavior: Pick<
    CompanionConfig,
    "tracksActiveWord" | "usesCanonicalMathProblem"
  > = {},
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
    ...behavior,
  };
}

export const ELLI = loadCompanion(
  "companions/elli.md",
  "ELEVENLABS_VOICE_ID_ILA",
  "MF3mGyEYCl7XYWbV9V6O",
  {
    tracksActiveWord: true,
    usesCanonicalMathProblem: false,
  },
);

export const MATILDA = loadCompanion(
  "companions/matilda.md",
  "ELEVENLABS_VOICE_ID_REINA",
  // Default: Gigi (premade) — bubbly/animation; override with ELEVENLABS_VOICE_ID_REINA
  "jBpfuIE2acCO8z3wKNLl",
  {
    tracksActiveWord: false,
    usesCanonicalMathProblem: true,
  },
);

/** Diagnostics / creator kiosk — Elli-class tools, Charlotte label + voice (diag TTS path). */
export const CHARLOTTE_CREATOR: CompanionConfig = {
  ...ELLI,
  name: "Charlotte",
  wakeNames: ["Charlotte"],
  childName: "creator",
  tracksActiveWord: false,
};

/** Every companion the live session can run, by the id her chart uses. */
const SESSION_COMPANIONS: Record<string, CompanionConfig> = { elli: ELLI, matilda: MATILDA, creator: CHARLOTTE_CREATOR };

/** The children call companions by each other's names (Reina has said "Ellie" to Matilda), so any companion name wakes the active one. */
export const COMPANION_WAKE_NAMES: readonly string[] = [
  ...new Set(Object.values(SESSION_COMPANIONS).flatMap((companion) => companion.wakeNames)),
];

/**
 * The live session's companion is the one her chart names (Law 12), never one fixed to the child's name. An id the
 * session cannot run yet degrades to Elli, so her session still starts.
 */
export function companionForSession(childName: ChildName, chartCompanionId: string | (() => string)): CompanionConfig {
  let id = "";
  try { id = (typeof chartCompanionId === "function" ? chartCompanionId() : chartCompanionId).trim().toLowerCase(); }
  catch (error) { console.warn(`  🎮 [companion] [session] [chart-unreadable] child=${childName} using=elli`, error); } // her session still starts
  const known = SESSION_COMPANIONS[id];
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
 */
export function companionPersonaMarkdown(companionId: string): string {
  const id = companionId.trim().toLowerCase();
  if (!/^[a-z0-9_-]+$/.test(id)) return readCompanionBaseMarkdown();
  return [
    readCompanionBaseMarkdown(),
    readUnderSrcIfPresent(`companions/${id}.md`),
    readUnderSrcIfPresent(`prompts/companions/${id}/personality.md`),
  ].filter(Boolean).join("\n\n");
}
