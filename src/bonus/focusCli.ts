/**
 * npm run bonus:focus (BONUS-02): point the bonus tutor at her current homework's main misconception, or clear it.
 *   npm run bonus:focus -- --child <id> --homework <homeworkId> --reason "<why>" [--check division-rules] [--by <who>]
 * --check names the code-made transfer check given after each urgent lesson (numbers she has never seen).
 *   npm run bonus:focus -- --child <id> --clear [--by <who>]
 * The paused experiment (cycle, plan, checks, lessons) is never touched; clearing resumes it as it was.
 */
import { getLearningCycle } from "../engine/learningCycleRepository";
import { TRANSFER_SKILLS, isTransferSkill } from "./blindCheck";
import { clearFocus, setUrgentFocus } from "./bonusFocus";
import { appendBonusEvent, readBonusState, writeBonusState } from "./bonusStore";

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

const childId = arg("child")?.trim().toLowerCase();
const by = arg("by") ?? process.env.USER ?? "operator";
const usage = ' 🎮 [bonus-focus] [usage] npm run bonus:focus -- --child <id> --homework <homeworkId> --reason "<why>" | --child <id> --clear';

try {
  if (!childId) throw new Error("missing --child");
  // The state is read right before each write (after the slower homework lookup) so a server write in between is not lost.
  const now = new Date();
  if (process.argv.includes("--clear")) {
    const state = readBonusState(childId);
    if (!state.focus) {
      console.log(` 🎮 [bonus-focus] [clear] [nothing-set] child=${childId}`);
    } else {
      writeBonusState(clearFocus(state, by, now));
      appendBonusEvent(childId, { type: "focus_cleared", homeworkId: state.focus.homeworkId, by });
      console.log(` 🎮 [bonus-focus] [cleared] child=${childId} homework=${state.focus.homeworkId} by=${by}; the paused experiment resumes`);
    }
  } else {
    const homeworkId = arg("homework");
    const why = arg("reason");
    if (!homeworkId || !why) throw new Error("missing --homework or --reason");
    const check = arg("check");
    if (check !== undefined && !isTransferSkill(check)) throw new Error(`unknown --check ${check}; known: ${TRANSFER_SKILLS.join(", ")}`);
    const transferSkill = check ?? null;
    // Read through the existing repository only to refuse a typo; the tutor reads the record again when it builds.
    if (!getLearningCycle(childId, homeworkId)) throw new Error(`no learning cycle for child=${childId} homework=${homeworkId}`);
    writeBonusState(setUrgentFocus(readBonusState(childId), { homeworkId, why, setBy: by, transferSkill }, now));
    appendBonusEvent(childId, { type: "focus_set", mode: "urgent", homeworkId, why, by, transferSkill });
    console.log(` 🎮 [bonus-focus] [set] child=${childId} mode=urgent homework=${homeworkId} check=${transferSkill ?? "none"} by=${by}; experiment paused, not reset`);
  }
} catch (error) {
  console.error(` 🎮 [bonus-focus] [failed] ${error instanceof Error ? error.message : String(error)}`);
  console.error(usage);
  process.exitCode = 1;
}
