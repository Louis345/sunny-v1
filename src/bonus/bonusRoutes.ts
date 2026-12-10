import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { Express, Request, Response } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { generateBlindCheck, gradeBlindAnswer, type BlindCheckSkill } from "./blindCheck";
import { finishBonus, meterView, startBonusCycle } from "./bonusCycle";
import { bonusEnabledFor, bonusPhase, type BonusState, type CheckRecord } from "./bonusPhase";
import { appendBonusEvent, bonusDir, lessonPath, readBonusState, writeBonusState, writeLesson } from "./bonusStore";
import { lessonContractProblems, runTutor, tutorCostUsd, tutorFolder, type Day0Summary, type TutorDelivery } from "./bonusTutor";
import { childVerdict, type ChildExperimentFacts, type SkillScores } from "./bonusVerdict";
import { grantBonusPrize } from "./bonusPrize";
import { getChildChart } from "../profiles/childChart";

/**
 * The bonus routes (bonus-node ticket). Everything the bonus needs goes through here; it never edits a
 * published board. Phases: check -> building -> ready -> (finish) -> waiting/building -> ... -> complete.
 */
export type BonusRouteDeps = {
  contextRoot?: string;
  env?: Partial<Record<string, string | undefined>>;
  now: () => Date;
  loadChart: (childId: string) => Record<string, unknown>;
  deliver: (input: { skill: BlindCheckSkill; folder: ReturnType<typeof tutorFolder>; firstBonus: boolean; repairNotes?: string[] }) => Promise<TutorDelivery>;
  grantPrize: (childId: string, prizeId: string) => void;
  /** Her companion's ElevenLabs voice for a lesson line; never a browser voice (owner rule 2026-12-09). */
  speak?: (childId: string, text: string) => Promise<Buffer>;
};

const MAX_SAY_CHARS = 600;

/** ElevenLabs text-to-speech in the voice Sunny already uses for her companion (ELEVENLABS_VOICE_ID_<CHILD>). */
export async function speakWithElevenLabs(childId: string, text: string, env: Partial<Record<string, string | undefined>> = process.env): Promise<Buffer> {
  const voiceId = env[`ELEVENLABS_VOICE_ID_${childId.toUpperCase()}`] ?? env.SUNNY_BONUS_VOICE_ID;
  const key = env.ELEVENLABS_API_KEY;
  if (!voiceId || !key) throw new Error(`bonus_voice_unconfigured child=${childId}`);
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: env.SUNNY_BONUS_VOICE_ENGINE ?? "eleven_multilingual_v2" }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`bonus_voice_failed ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return Buffer.from(await response.arrayBuffer());
}

/** The owner chose the taught skill (rounding); the untouched comparison skill is fixed with it (2026-12-09). */
export const TAUGHT_SKILL: BlindCheckSkill = "rounding";
export const CONTROL_SKILL: BlindCheckSkill = "three-digit-subtraction";
export const BONUS_PRIZE = {
  id: "game:chess",
  name: "Chess",
  previewVideo: "/bonus/curtain/prize/chess-demo.webm",
  poster: "/bonus/curtain/prize/chess-poster.jpg",
};
const MAX_BUILD_ATTEMPTS = 2; // the tutor's page plus one repair round (Law 2: bounded)

export function defaultBonusDeps(): BonusRouteDeps {
  const client = new Anthropic();
  return {
    now: () => new Date(),
    loadChart: (childId) => getChildChart(childId) as unknown as Record<string, unknown>,
    deliver: (input) => runTutor({ client, ...input }),
    grantPrize: grantBonusPrize,
    speak: (childId, text) => speakWithElevenLabs(childId, text),
  };
}

const childParam = (req: Request) => (typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "");

function day0Summary(state: BonusState, skill: BlindCheckSkill): Day0Summary | null {
  const record = state.checks.find((row) => row.checkpoint === "day0" && row.skill === skill);
  if (!record) return null;
  const items = generateBlindCheck({ childId: state.childId, skill, checkpoint: "day0" }).items;
  const kind = (id: string) => items.find((item) => item.id === id)?.transfer;
  const near = record.answers.filter((a) => kind(a.itemId) === "near");
  const far = record.answers.filter((a) => kind(a.itemId) === "far");
  return {
    right: record.right, total: record.total,
    nearRight: near.filter((a) => a.correct).length, nearTotal: near.length,
    farRight: far.filter((a) => a.correct).length, farTotal: far.length,
  };
}

export function experimentFacts(state: BonusState): ChildExperimentFacts {
  const scores = (skill: BlindCheckSkill): SkillScores => Object.fromEntries(
    state.checks.filter((row) => row.skill === skill).map((row) => [row.checkpoint, row.right]),
  );
  const finished = state.bonuses.filter((row) => row.finishedAt).length;
  const started = Math.max(finished, state.bonuses.filter((row) => row.startedAt || row.finishedAt).length);
  const costs = state.bonuses.map((row) => row.costUsd);
  return {
    childId: state.childId,
    taught: scores(state.cycle?.taughtSkill ?? TAUGHT_SKILL),
    control: scores(state.cycle?.controlSkill ?? CONTROL_SKILL),
    bonusesStarted: started,
    bonusesFinished: finished,
    blockedSessions: state.blockedSessions ?? 0,
    costPerBonusUsd: costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : 0,
  };
}

export function registerBonusRoutes(app: Express, deps: BonusRouteDeps = defaultBonusDeps()): void {
  const building = new Map<string, Promise<void>>();
  const notReady = new Map<string, string>();
  const root = deps.contextRoot;
  const enabled = (childId: string) => bonusEnabledFor(childId, deps.env ?? process.env);

  async function build(childId: string): Promise<void> {
    const state = readBonusState(childId, root);
    const firstBonus = !state.cycle;
    const taught = state.cycle?.taughtSkill ?? TAUGHT_SKILL;
    let chart: Record<string, unknown> = {};
    try { chart = deps.loadChart(childId); }
    catch (error) { console.warn(` 🎮 [bonus] [tutor] [chart-unavailable] child=${childId} ${error instanceof Error ? error.message : String(error)}`); }
    const folder = tutorFolder({
      chart, skill: taught, day0: day0Summary(state, taught),
      ownHistory: state.bonuses.map((row) => ({ bonusId: row.bonusId, bet: row.bet ?? { plan: "", why: "", expectedScore: 0 }, finished: Boolean(row.finishedAt), ...(row.score ? { ownScore: row.score } : {}) })),
    });
    let repairNotes: string[] | undefined;
    let costUsd = 0;
    for (let attempt = 1; attempt <= MAX_BUILD_ATTEMPTS; attempt++) {
      const delivery = await deps.deliver({ skill: taught, folder, firstBonus, ...(repairNotes ? { repairNotes } : {}) });
      costUsd += tutorCostUsd(delivery.usage, deps.env ?? process.env);
      const problems = lessonContractProblems(delivery.lessonHtml);
      if (problems.length) {
        console.warn(` 🎮 [bonus] [tutor] [page-rejected] child=${childId} attempt=${attempt} problems=${problems.join("; ")}`);
        repairNotes = problems;
        continue;
      }
      const now = deps.now().toISOString();
      const fresh = readBonusState(childId, root);
      let next: BonusState = fresh;
      if (!fresh.cycle) {
        const planned = delivery.plan!.plannedBonuses;
        const raw = delivery.plan!.spacingDays.slice(0, planned).map((d) => Math.max(0, Math.min(30, Math.round(d))));
        while (raw.length < planned) raw.push(raw[raw.length - 1] ?? 0);
        const spacingDays = [...raw].sort((a, b) => a - b);
        next = {
          ...fresh,
          cycle: startBonusCycle({ childId, taughtSkill: TAUGHT_SKILL, controlSkill: CONTROL_SKILL, plannedBonuses: planned, prizeId: BONUS_PRIZE.id, startedAt: now }),
          plan: { plannedBonuses: planned, spacingDays, why: delivery.bet.why, expectedScore: delivery.bet.expectedScore, decidedAt: now },
        };
      }
      const bonusId = `b${next.bonuses.length + 1}`;
      writeLesson(childId, bonusId, delivery.lessonHtml, root);
      next = { ...next, bonuses: [...next.bonuses, { bonusId, builtAt: now, startedAt: null, finishedAt: null, costUsd, bet: delivery.bet }] };
      writeBonusState(next, root);
      appendBonusEvent(childId, { type: "bonus_built", bonusId, attempts: attempt, costUsd, bet: delivery.bet, ...(firstBonus ? { plan: next.plan } : {}) }, root);
      notReady.delete(childId);
      return;
    }
    throw new Error(`bonus_tutor_page_unusable ${repairNotes?.join("; ") ?? ""}`);
  }

  function kick(childId: string): void {
    if (building.has(childId) || notReady.has(childId)) return;
    console.log(` 🎮 [bonus] [tutor] [building] child=${childId}`);
    const job = build(childId)
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        notReady.set(childId, reason);
        console.error(` 🎮 [bonus] [tutor] [not-ready] child=${childId} ${reason}`);
        try { appendBonusEvent(childId, { type: "bonus_not_ready", reason }, root); }
        catch (logError) { console.error(" 🎮 [bonus] [event] [failed]", logError); }
      })
      .finally(() => building.delete(childId));
    building.set(childId, job);
  }

  function view(childId: string) {
    const state = readBonusState(childId, root);
    const meter = state.cycle ? meterView(state.cycle) : { filled: 0, total: state.plan?.plannedBonuses ?? 0, unlocked: false };
    const base = { enabled: true, meter, prize: BONUS_PRIZE };
    if (building.has(childId)) return { ...base, phase: "building" as const };
    const phase = bonusPhase(state, deps.now());
    if (phase.phase === "needs-tutor") {
      if (notReady.has(childId)) return { ...base, phase: "not-ready" as const };
      kick(childId);
      return { ...base, phase: "building" as const };
    }
    if (phase.phase === "check") {
      const check = generateBlindCheck({ childId, skill: phase.skill, checkpoint: phase.checkpoint });
      const partial = state.partial?.checkpoint === phase.checkpoint && state.partial.skill === phase.skill ? state.partial : null;
      return { ...base, ...phase, items: check.items.map(({ id, prompt, transfer }) => ({ id, prompt, transfer })), answered: partial?.answers.map((a) => a.itemId) ?? [] };
    }
    if (phase.phase === "ready") return { ...base, ...phase, lessonUrl: `/api/bonus/${childId}/lesson/${phase.bonusId}` };
    return { ...base, ...phase };
  }

  app.get("/api/bonus/:childId", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.json({ enabled: false });
    try { res.json(view(childId)); }
    catch (error) {
      console.error(` 🎮 [bonus] [view] [failed] child=${childId}`, error);
      res.status(500).json({ enabled: true, phase: "not-ready", error: error instanceof Error ? error.message : String(error) });
    }
  });

  // One answer at a time, saved as she gives it; the check is graded once every item has an answer.
  app.post("/api/bonus/:childId/answer", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const body = (req.body ?? {}) as { checkpoint?: string; skill?: string; itemId?: string; response?: string };
    const state = readBonusState(childId, root);
    const phase = bonusPhase(state, deps.now());
    if (phase.phase !== "check" || phase.checkpoint !== body.checkpoint || phase.skill !== body.skill) {
      return res.status(409).json({ error: "bonus_check_not_due", due: phase });
    }
    const { checkpoint, skill } = phase;
    const items = generateBlindCheck({ childId, skill, checkpoint }).items;
    const itemId = String(body.itemId ?? "");
    if (!items.some((item) => item.id === itemId)) return res.status(400).json({ error: "bonus_check_bad_item" });
    const now = deps.now().toISOString();
    const earlier = state.partial?.checkpoint === checkpoint && state.partial.skill === skill ? state.partial.answers : [];
    const answers = [...earlier.filter((a) => a.itemId !== itemId), { itemId, response: String(body.response ?? ""), answeredAt: now }];
    if (answers.length < items.length) {
      writeBonusState({ ...state, partial: { checkpoint, skill, answers } }, root);
      console.log(` 🎮 [bonus] [answer] [saved] child=${childId} ${checkpoint} ${skill} ${answers.length}/${items.length}`);
      return res.json({ saved: true, finished: false, answered: answers.length, total: items.length });
    }
    const given = new Map(answers.map((a) => [a.itemId, a]));
    const graded = items.map((item) => {
      const a = given.get(item.id)!;
      return { itemId: item.id, response: a.response, correct: gradeBlindAnswer(item, a.response), answeredAt: a.answeredAt };
    });
    const record: CheckRecord = { skill, checkpoint, right: graded.filter((a) => a.correct).length, total: items.length, takenAt: now, answers: graded };
    writeBonusState({ ...state, partial: null, checks: [...state.checks, record] }, root);
    appendBonusEvent(childId, { type: "check_taken", skill, checkpoint, right: record.right, total: record.total }, root);
    console.log(` 🎮 [bonus] [check] [graded] child=${childId} ${checkpoint} ${skill} ${record.right}/${record.total}`);
    res.json({ saved: true, finished: true, right: record.right, total: record.total });
  });

  app.post("/api/bonus/:childId/start", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const bonusId = String((req.body ?? {}).bonusId ?? "");
    const state = readBonusState(childId, root);
    const row = state.bonuses.find((b) => b.bonusId === bonusId);
    if (!row) return res.status(404).json({ error: "bonus_missing" });
    if (!row.startedAt) {
      writeBonusState({ ...state, bonuses: state.bonuses.map((b) => (b.bonusId === bonusId ? { ...b, startedAt: deps.now().toISOString() } : b)) }, root);
      appendBonusEvent(childId, { type: "bonus_started", bonusId }, root);
    }
    res.json({ ok: true });
  });

  app.post("/api/bonus/:childId/finish", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const body = (req.body ?? {}) as { bonusId?: string; right?: number; total?: number };
    const state = readBonusState(childId, root);
    const row = state.bonuses.find((b) => b.bonusId === body.bonusId);
    if (!row || !state.cycle) return res.status(404).json({ error: "bonus_missing" });
    const before = meterView(state.cycle);
    if (row.finishedAt) return res.json({ before, meter: before, unlocked: before.unlocked });
    const now = deps.now().toISOString();
    const score = { right: Math.max(0, Number(body.right) || 0), total: Math.max(0, Number(body.total) || 0) };
    const cycle = finishBonus(state.cycle, { bonusId: row.bonusId, finishedAt: now, score });
    const meter = meterView(cycle);
    writeBonusState({ ...state, cycle, bonuses: state.bonuses.map((b) => (b.bonusId === row.bonusId ? { ...b, startedAt: b.startedAt ?? now, finishedAt: now, score } : b)) }, root);
    appendBonusEvent(childId, { type: "bonus_finished", bonusId: row.bonusId, ownScore: score, meter }, root);
    if (meter.unlocked && !before.unlocked) {
      try {
        deps.grantPrize(childId, cycle.prizeId);
        appendBonusEvent(childId, { type: "prize_granted", prizeId: cycle.prizeId }, root);
      } catch (error) {
        console.error(` 🎮 [bonus] [prize] [grant-failed] child=${childId}`, error);
      }
    }
    res.json({ before, meter, unlocked: meter.unlocked });
  });

  app.get("/api/bonus/:childId/lesson/:bonusId", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).send("bonus off");
    try {
      const file = lessonPath(childId, String(req.params.bonusId), root);
      if (!fs.existsSync(file)) return res.status(404).send("lesson missing");
      res.type("html").send(fs.readFileSync(file, "utf8"));
    } catch (error) {
      console.error(` 🎮 [bonus] [lesson] [failed] child=${childId}`, error);
      res.status(400).send("bad lesson id");
    }
  });

  // A lesson line spoken in her companion's voice; each distinct line is made once and kept.
  app.post("/api/bonus/:childId/say", async (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const text = String((req.body ?? {}).text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SAY_CHARS);
    if (!text) return res.status(400).json({ error: "bonus_say_empty" });
    if (!deps.speak) return res.status(503).json({ error: "bonus_voice_unavailable" });
    const file = path.join(bonusDir(childId, root), "speech", `${crypto.createHash("sha1").update(text).digest("hex")}.mp3`);
    try {
      if (!fs.existsSync(file)) {
        const audio = await deps.speak(childId, text);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, audio);
        console.log(` 🎮 [bonus] [say] [recorded] child=${childId} chars=${text.length}`);
      }
      res.type("audio/mpeg").send(fs.readFileSync(file));
    } catch (error) {
      console.error(` 🎮 [bonus] [say] [failed] child=${childId}`, error);
      res.status(502).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get("/api/bonus/:childId/verdict", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId) return res.status(400).json({ error: "Missing childId" });
    const facts = experimentFacts(readBonusState(childId, root));
    res.json({ facts, ...childVerdict(facts) });
  });
}
