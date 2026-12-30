/**
 * Her subject doors (owner, 2026-12-01): each child has homework in several subjects at once, one lane per subject.
 * She opens a subject herself, by tapping its picture door or by asking her companion. One rule, in one place: a door
 * opens only onto one of her own lanes whose board is published and playable. It moves only her selected subject (the
 * same lane writer the parent switch uses), never her learning records.
 */
import type { HomeworkDomain } from "../context/schemas/learningProfile";
import { HOMEWORK_DOMAINS, normalizeHomeworkDomain, selectHomeworkDomain } from "../engine/homeworkLanes";
import { getLearningCycle, type LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { listBoardInstances, nothingLeftToBuild } from "../engine/learningBoardInstances";
import { raiseParentAlert, watchRewardStock } from "../engine/sunnyHealth";
import { getMathGenerationStatus } from "../engine/adaptiveMathDiscovery";
import { getChildChart, type ChildChart } from "../profiles/childChart";
import { boardBeingBuilt } from "./session-triggers";
import { barFull, barLog, barSections, lockedWhy, type SubjectDoor, type SurpriseRoom } from "../shared/subjectDoor";
import { goalToday, repsToday, repsTowardGoal } from "../engine/dailyGoals";
import { testPlanProgress } from "../engine/testPlan";
import { familyDay } from "../utils/familyCalendar";
import { grantNodeChest } from "../engine/companionCareEngine";
import { mirrorCompanionCareToLearningProfile, saveCompanionCarePlan } from "../profiles/companionCarePlan";
import type { NodeChest } from "../shared/companionCareTypes";
import { GOAL_ITEM_IDS } from "../shared/rewardCatalog";
import { PRICE_LIST, REWARD_CATALOG } from "../shared/itemLedger";

export type { SubjectDoor, SurpriseRoom };
export type SubjectDoorVia = "tap" | "voice";
export type SubjectDoorRefusal = "unknown_subject" | "board_building" | "no_board" | "no_new_homework";
export type SubjectDoorResult =
  | { ok: true; domain: HomeworkDomain; switched: boolean }
  | { ok: false; domain: HomeworkDomain | null; reason: SubjectDoorRefusal };

/** Math and spelling boards exist only on her canonical learning cycle; the board route enforces the same rule. */
export function requiresCanonicalCycle(domain: string | null | undefined): boolean {
  return domain === "math" || domain === "spelling";
}

type DoorChart = Pick<ChildChart, "childId" | "rootDir" | "homework"> & { sessionPlan: { waterfall: { activeByDomain: ChildChart["sessionPlan"]["waterfall"]["activeByDomain"] } } };

function laneCycle(chart: DoorChart, domain: HomeworkDomain, homeworkId: string): LearningCycleRecordV2 | null {
  try { return getLearningCycle(chart.childId, homeworkId, { rootDir: chart.rootDir }); }
  catch (error) {
    console.warn(` 🎮 [subject-door] [lane] [unreadable] child=${chart.childId} domain=${domain} reason=${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function laneBuildJob(chart: DoorChart, domain: HomeworkDomain, homeworkId: string): { phase?: string | null } | null {
  try { return getMathGenerationStatus(chart.childId, homeworkId, { rootDir: chart.rootDir }); }
  catch (error) {
    console.warn(` 🎮 [subject-door] [build-job] [unreadable] child=${chart.childId} domain=${domain} reason=${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** Her doors, from her chart's lanes: one per subject she has homework for, in a fixed subject order. */
export function subjectDoorsFromChart(chart: DoorChart): SubjectDoor[] {
  const lanes = chart.homework?.activeByDomain ?? {};
  const today = familyDay(new Date());
  return HOMEWORK_DOMAINS.flatMap((domain): SubjectDoor[] => {
    const lane = lanes[domain];
    if (!lane) return [];
    const homeworkId = lane.homeworkId ?? lane.weekOf;
    const cycle = homeworkId ? laneCycle(chart, domain, homeworkId) : null;
    const lanePlan = chart.sessionPlan?.waterfall?.activeByDomain?.[domain];
    // Nothing worth doing until new homework: all played (DONE-01), or the day after her school test (DONE-02; test
    // day itself stays open for last practice). A locked door, never a board to wait on.
    const done = (cycle ? nothingLeftToBuild(cycle) : null) ?? (lane.testDate && familyDay(lane.testDate) < today ? "test_over" : null);
    // Published = she can play it now (a successor being prepared does not take away the board she has).
    const ready = !done && cycle
      ? listBoardInstances(cycle).some((board) => board.publishedAt !== null)
      : !requiresCanonicalCycle(domain) && Boolean(lanePlan?.adventureBoard);
    const job = !ready && homeworkId ? laneBuildJob(chart, domain, homeworkId) : null;
    const building = !ready && !done && (boardBeingBuilt(cycle, job) || (cycle != null && cycle.lifecycle !== "blocked"));
    // Her star arch: the Planner's goal for this subject today (none set: no arch) and her own right answers today.
    const goal = cycle ? goalToday(cycle, today) : null;
    return [{ domain, ready, building, testDate: lane.testDate ?? null, current: chart.homework?.selectedDomain === domain,
      goal: goal ? { reps: goal.reps, why: goal.why } : null, repsToday: !cycle ? 0 : (goal ? repsTowardGoal(cycle, goal) : repsToday(cycle, domain, today)).length,
      testPlan: cycle ? testPlanProgress(cycle, today) : null, ...(done ? { done } : {}) }];
  });
}

/** The grand door's surprise is a chest from her loot table, keyed by the family day: its receipt is the chest itself. */
const surpriseKey = (day: string) => ({ homeworkId: `subject-doors:${day}`, nodeId: "surprise-room" });
type SurpriseChart = DoorChart & Pick<ChildChart, "companionCare">;

/** Today's surprise room: ready when her one bar to the tests is full (REPS-01; daily goals no longer open it), opened once a day. */
export function surpriseRoomFromChart(chart: SurpriseChart, doors = subjectDoorsFromChart(chart)): SurpriseRoom {
  const day = familyDay(new Date()), key = surpriseKey(day);
  const ready = barFull(barSections(doors));
  const opened = (chart.companionCare.plan.economy.nodeChests ?? []).some((chest) => chest.homeworkId === key.homeworkId && chest.nodeId === key.nodeId);
  return { day, ready, opened };
}

export type SurpriseRoomResult =
  | { ok: true; granted: boolean; chest: NodeChest; balance: number; unlocked?: { itemId: string; name: string } }
  | { ok: false; reason: "no_bar" | "bar_not_full" };

/**
 * The grand door opens (owner, 2026-12-01; REPS-01 2026-12-12): once a family day, when her one bar is full. She gets a
 * chest from the existing loot table (coins, call seconds, maybe a collection item; its earn rates, epic or better), saved
 * with its receipt. A second open that day pays nothing more and shows the same chest.
 */
export function openSurpriseRoom(childId: string, opts: { rootDir?: string; roll?: () => number } = {}): SurpriseRoomResult {
  const chart = getChildChart(childId, opts.rootDir ? { rootDir: opts.rootDir } : undefined);
  const doors = subjectDoorsFromChart(chart), room = surpriseRoomFromChart(chart, doors);
  const sections = barSections(doors), bar = barLog(sections);
  if (!room.ready) {
    const reason = sections.length ? "bar_not_full" as const : "no_bar" as const;
    console.log(` 🎮 [subject-door] [door] [shut] child=${chart.childId} day=${room.day} reason=${reason} sections=${bar}`);
    return { ok: false, reason };
  }
  const opened = grantNodeChest(chart.companionCare.plan, { ...surpriseKey(room.day), kind: "epic", nowIso: new Date().toISOString(), roll: opts.roll });
  // Reward goals (owner, 2026-12-02): today's open also unlocks her next locked goal item, in catalog order. The chest
  // receipt keeps it once a day; once every goal item is unlocked she gets the chest alone.
  const already = opened.plan.economy.unlockedItemIds ?? [];
  const nextGoal = opened.granted ? GOAL_ITEM_IDS.find((id) => !already.includes(id)) : undefined;
  const plan = nextGoal ? { ...opened.plan, economy: { ...opened.plan.economy, unlockedItemIds: [...already, nextGoal] } } : opened.plan;
  if (opened.granted) {
    saveCompanionCarePlan(chart, plan);
    mirrorCompanionCareToLearningProfile(chart, plan);
    void watchRewardStock(plan, { rootDir: opts.rootDir });
  }
  const unlocked = nextGoal ? { itemId: nextGoal, name: REWARD_CATALOG.find((item) => item.id === nextGoal)?.name ?? nextGoal } : undefined;
  if (unlocked) console.log(` 🎮 [subject-door] [surprise] [unlocked] child=${chart.childId} item=${unlocked.itemId} day=${room.day}`);
  const chest = opened.chest;
  if (opened.granted) console.log(` 🎮 [subject-door] [door] [opened] child=${chart.childId} day=${room.day} reason=bar_full sections=${bar}`);
  console.log(` 🎮 [subject-door] [surprise] [${opened.granted ? "opened" : "already-opened"}] child=${chart.childId} day=${room.day} sections=${bar} rarity=${chest.rarity} coins=${chest.coins} callSeconds=${chest.callSeconds ?? 0} bonus=${chest.bonus ? (chest.bonus.kind === "item" ? chest.bonus.itemId : `${chest.bonus.minutes}min`) : "none"}`);
  return { ok: true, granted: opened.granted, chest, balance: plan.economy.coins, ...(unlocked ? { unlocked } : {}) };
}

/** Opens one of her doors: moves her selected subject when its board is playable, or says why not. */
export function openSubjectDoor(
  childId: string,
  requested: unknown,
  opts: { via: SubjectDoorVia; words?: string; rootDir?: string },
): SubjectDoorResult {
  const domain = normalizeHomeworkDomain(requested) ?? null;
  const chart = getChildChart(childId, opts.rootDir ? { rootDir: opts.rootDir } : undefined);
  const door = domain ? subjectDoorsFromChart(chart).find((candidate) => candidate.domain === domain) : undefined;
  const words = opts.via === "voice" && opts.words?.trim() ? ` words=${JSON.stringify(opts.words.trim().slice(0, 200))}` : "";
  const reason: SubjectDoorRefusal | null = !door ? "unknown_subject" : door.done ? "no_new_homework" : door.ready ? null : door.building ? "board_building" : "no_board";
  if (!door || reason) {
    console.log(` 🎮 [subject-door] [refused] child=${chart.childId} domain=${domain ?? String(requested ?? "none").slice(0, 40)} via=${opts.via} reason=${reason}${door?.done ? ` done=${door.done}` : ""}${words}`);
    // The parent learns new homework is missing (DONE-01), once a family day per subject.
    if (door?.done) void raiseParentAlert({ childId: chart.childId, kind: `no_new_homework:${door.domain}`,
      text: `${chart.childId} tapped ${door.domain}, but ${lockedWhy(door.done)}, so the door is locked. Add her new ${door.domain} homework.` },
    { rootDir: opts.rootDir, once: `no_new_homework:${door.domain}:${familyDay(new Date())}` })
      .catch((error: unknown) => console.error(` 🎮 [subject-door] [parent-alert] [failed] child=${chart.childId}`, error));
    return { ok: false, domain, reason: reason ?? "unknown_subject" };
  }
  if (!door.current) selectHomeworkDomain(chart.childId, door.domain, { rootDir: opts.rootDir, source: `subject door (${opts.via})` });
  console.log(` 🎮 [subject-door] [opened] child=${chart.childId} domain=${door.domain} via=${opts.via} switched=${!door.current}${words}`);
  return { ok: true, domain: door.domain, switched: !door.current };
}

/**
 * The facts her companion gets about her subjects: which she has, whether each board is ready, which is open. Each turn
 * gets that much; `detail` (lookUp test_goal, Part 6) adds test dates and today's goal reps.
 */
export function describeSubjectDoorsForCompanion(doors: SubjectDoor[], opts: { detail?: boolean } = {}): string {
  if (doors.length < 2) return "";
  const rows = doors.map((door) => [
    door.done ? `- ${door.domain}: door locked, ${lockedWhy(door.done)}; nothing new to play until new homework comes in`
      : `- ${door.domain}: board ${door.ready ? "ready" : door.building ? "still being built" : "not made yet"}`,
    opts.detail && door.testDate ? `, school test ${door.testDate}` : "",
    opts.detail && door.goal ? `, today ${door.repsToday ?? 0} of her own right answers toward the Planner's goal of ${door.goal.reps}` : "",
    door.current ? " (open now)" : "",
  ].join(""));
  return ["[Her subjects: each has its own door and its own board]", ...rows,
    `- FaceTime: blue phone door, always there, homework or not. ${PRICE_LIST.callMinutes5} coins = 5 minutes of call with you, her games and closet. She taps it.`].join("\n");
}

const DOOR_EVENT_ACTIONS = new Set(["shown", "chosen", "home", "refused", "renderer", "turned_back", "links", "prize_look", "battle_ready", "facetime_look", "facetime_short", "facetime_paid", "switch_child"]);
/** "math:7,spelling:30" as subject and count pairs; anything else is dropped. At most one pair per subject. */
function linkCounts(value: unknown): Array<{ domain: HomeworkDomain; count: number }> {
  if (typeof value !== "string") return [];
  const rows = value.split(",").slice(0, HOMEWORK_DOMAINS.length).flatMap((part) => {
    const match = /^([a-z_]+):(\d{1,3})$/.exec(part.trim()), domain = match ? normalizeHomeworkDomain(match[1]) : null;
    return match && domain ? [{ domain, count: Number(match[2]) }] : [];
  });
  return rows.filter((row, index) => rows.findIndex((other) => other.domain === row.domain) === index);
}
const linkText = (rows: Array<{ domain: HomeworkDomain; count: number }>) => rows.map((row) => `${row.domain}:${row.count}`).join(",") || undefined;

/**
 * A big-door moment as facts for her companion to say in her own words (owner, 2026-12-21): the links she just earned
 * off its chains, or her look at what is behind it. Null for every other door moment, and when nothing usable came.
 */
export function doorChainFact(action: string, fields: Record<string, unknown>): string | null {
  const fell = linkCounts(fields.fell).filter((row) => row.count > 0), left = linkCounts(fields.left);
  const still = left.some((row) => row.count > 0)
    ? `Still on the door: ${left.map((row) => `${row.domain} ${row.count}`).join(", ")}. When every chain is gone the big door opens.`
    : left.length ? "No links are left on the door: the big door is about to open." : "";
  if (action === "links" && fell.length) {
    return `[board_event] She is back at her doors. On her big door, ${fell.map((row) => `${row.count} ${row.domain}`).join(" and ")} link${fell.length === 1 && fell[0].count === 1 ? "" : "s"} just fell off the chains: each link is one answer she got right on her own. ${still}`.trim();
  }
  if (action === "prize_look" && left.length) {
    return `[board_event] She tapped her locked big door and is watching what is behind it: the face-off, where two companions try out in front of her and she is the judge. ${still}`.trim();
  }
  if (action === "battle_ready") {
    return "[board_event] Her big door is ready for her right now: behind it is the face-off, where she picks a companion, two companions try out in front of her and she is the judge. A tap on the big door opens it; she decides when.";
  }
  const coins = count(fields.coins), price = count(fields.price);
  if (action === "facetime_short" && coins !== undefined && price !== undefined) {
    return `[board_event] She tapped the FaceTime door. It costs ${price} coins and she has ${coins}, so it did not open and nothing was taken. Right answers and chests on her boards earn coins.`;
  }
  return null;
}
const short = (value: unknown, max = 200) => (typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : undefined);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined);

/** A kiosk door moment as saved in her session record: known actions and fields only. */
export function subjectDoorEventRecord(event: Record<string, unknown>): { action: string; fields: Record<string, unknown>; logLine: string } | null {
  const action = String(event.action ?? "");
  if (!DOOR_EVENT_ACTIONS.has(action)) return null;
  const subjects = Array.isArray(event.subjects)
    ? event.subjects.flatMap((row) => {
      const domain = normalizeHomeworkDomain((row as Record<string, unknown>)?.domain);
      return domain ? [{ domain, ready: (row as Record<string, unknown>).ready === true, building: (row as Record<string, unknown>).building === true,
        ...((row as Record<string, unknown>).locked === true ? { locked: true } : {}) }] : [];
    })
    : undefined;
  const raw: Record<string, unknown> = {
    subjects, domain: normalizeHomeworkDomain(event.domain), from: normalizeHomeworkDomain(event.from),
    order: count(event.order), msToChoose: count(event.msToChoose), via: event.via === "voice" || event.via === "tap" ? event.via : undefined,
    words: event.via === "voice" ? short(event.words) : undefined, stopsDone: count(event.stopsDone), reason: short(event.reason, 60),
    renderer: event.renderer === "3d" || event.renderer === "flat" ? event.renderer : undefined, fps: count(event.fps),
    level: typeof event.level === "number" && Number.isInteger(event.level) && event.level >= 0 && event.level <= 3 ? event.level : undefined,
    coins: action.startsWith("facetime_") ? count(event.coins) : undefined, price: action.startsWith("facetime_") ? count(event.price) : undefined,
    bar: action === "shown" ? short(event.bar, 160) : undefined,
    fell: action === "links" ? linkText(linkCounts(event.fell)) : undefined,
    left: action === "links" || action === "prize_look" ? linkText(linkCounts(event.left)) : undefined,
  };
  const fields = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined));
  if (action === "renderer") {
    const drawn = fields.renderer === "flat" ? "[flat-fallback]" : `[${fields.renderer ?? "unknown"}]`;
    return { action, fields, logLine: `${drawn} fps=${fields.fps ?? "unknown"}${fields.level !== undefined ? ` level=${fields.level}` : ""}` };
  }
  const detail = [
    subjects ? `subjects=${subjects.map((row) => `${row.domain}:${row.ready ? "ready" : row.building ? "building" : "locked" in row ? "locked" : "none"}`).join(",")}` : "",
    fields.domain ? `domain=${fields.domain}` : "", fields.from ? `from=${fields.from}` : "", fields.via ? `via=${fields.via}` : "",
    fields.order !== undefined ? `order=${fields.order}` : "", fields.msToChoose !== undefined ? `ms=${fields.msToChoose}` : "",
    fields.stopsDone !== undefined ? `stopsDone=${fields.stopsDone}` : "", fields.reason ? `reason=${fields.reason}` : "",
    fields.renderer ? `renderer=${fields.renderer}` : "", fields.fps !== undefined ? `fps=${fields.fps}` : "",
    fields.coins !== undefined ? `coins=${fields.coins}` : "", fields.price !== undefined ? `price=${fields.price}` : "",
    fields.bar ? `bar=${fields.bar}` : "", fields.fell ? `fell=${fields.fell}` : "", fields.left ? `left=${fields.left}` : "",
  ].filter(Boolean).join(" ");
  return { action, fields, logLine: detail };
}
