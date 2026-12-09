import fs from "fs";
import path from "path";
import { resolveContextRoot } from "../utils/contextRoot";
import type { BonusState } from "./bonusPhase";

/**
 * The bonus keeps its own small record per child, beside her other files: state.json (current cycle),
 * events.ndjson (append-only history the verdict reads), and lessons/<bonusId>.html (what the tutor made).
 * A KILL removes the code, never these records.
 */
export function bonusDir(childId: string, contextRoot = resolveContextRoot()): string {
  return path.join(contextRoot, childId, "bonus");
}

export function readBonusState(childId: string, contextRoot?: string): BonusState {
  const file = path.join(bonusDir(childId, contextRoot), "state.json");
  if (!fs.existsSync(file)) return { childId, cycle: null, plan: null, checks: [], bonuses: [] };
  return JSON.parse(fs.readFileSync(file, "utf8")) as BonusState;
}

export function writeBonusState(state: BonusState, contextRoot?: string): void {
  const dir = bonusDir(state.childId, contextRoot);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "state.json");
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

export function appendBonusEvent(childId: string, event: Record<string, unknown>, contextRoot?: string): void {
  const dir = bonusDir(childId, contextRoot);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, "events.ndjson"), `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
  console.log(` 🎮 [bonus] [event] [recorded] child=${childId} type=${String(event.type)}`);
}

export function lessonPath(childId: string, bonusId: string, contextRoot?: string): string {
  if (!/^[a-z0-9-]+$/i.test(bonusId)) throw new Error(`bonus_lesson_bad_id ${bonusId}`);
  return path.join(bonusDir(childId, contextRoot), "lessons", `${bonusId}.html`);
}

export function writeLesson(childId: string, bonusId: string, html: string, contextRoot?: string): void {
  const file = lessonPath(childId, bonusId, contextRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}
