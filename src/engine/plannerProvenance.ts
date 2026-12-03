/**
 * Contract 70: which model made a saved Planner decision, and sha256 hashes of what it was asked, read from that
 * decision's own provider receipts. requestHash is the receipt's id (sha256 of the full request contract, the last
 * turn's for a tools conversation); promptHash is sha256 of the prompt text (the tools question's prompt, or the
 * frozen request's system and messages). Read only; nothing here throws.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { recordFact } from "../chart/spelling/record";
import { withLedgerChart } from "../chart/ledgerWrite";

export type PlannerDecisionProvenance = { modelId: string | null; promptHash: string | null; requestHash: string | null; turns: number };
const HASH = /^[a-f0-9]{64}$/;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const readJson = (file: string): Record<string, unknown> | undefined => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>; } catch { return undefined; }
};

export function plannerDecisionProvenance(draftDir: string, stage: string): PlannerDecisionProvenance | undefined {
  try {
    const receipts = path.join(draftDir, "provider-receipts");
    if (!fs.existsSync(receipts)) return undefined;
    const prefix = `${stage}-tools-turn-`;
    const turns = fs.readdirSync(receipts).flatMap(name => {
      const turn = name.startsWith(prefix) && name.endsWith(".stage.json") ? Number(name.slice(prefix.length, -".stage.json".length)) : NaN;
      return Number.isSafeInteger(turn) ? [turn] : [];
    }).sort((a, b) => a - b);
    const pointer = turns.length ? path.join(receipts, `${prefix}${turns.at(-1)}.stage.json`) : path.join(receipts, `${stage}.stage.json`);
    const hash = readJson(pointer)?.requestHash;
    if (typeof hash !== "string") return undefined;
    const requestHash = HASH.test(hash) ? hash : null;
    const receipt = requestHash ? readJson(path.join(receipts, `${requestHash}.json`)) : undefined;
    const question = readJson(path.join(draftDir, `${stage}-tools.question.json`));
    const frozen = readJson(path.join(draftDir, `${stage}.request.json`))?.request as { model?: unknown; system?: unknown; messages?: unknown } | undefined;
    const prompt = typeof question?.prompt === "string" ? question.prompt
      : frozen?.messages ? JSON.stringify({ system: frozen.system, messages: frozen.messages }) : null;
    const model = receipt?.model ?? question?.model ?? frozen?.model;
    return { modelId: typeof model === "string" && model.trim() ? model.trim() : null, promptHash: prompt === null ? null : sha256(prompt), requestHash, turns: Math.max(1, turns.length) };
  } catch (error) {
    console.error(` 🎮 [planner-provenance] [read] [failed] stage=${stage} reason=${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

/** The decision's provenance as one row in her chart (idempotent by homework and decision). Never throws. */
export function recordPlannerDecisionProvenance(input: { childId: string; homeworkId: string; decisionId: string; decidedAt: string; provenance: PlannerDecisionProvenance }): void {
  withLedgerChart(input.childId, "planner.decision_recorded", db => {
    recordFact(db, "planner.decision_recorded", { homeworkId: input.homeworkId, decisionId: input.decisionId, decidedAt: new Date(input.decidedAt).toISOString(),
      ...input.provenance }, { occurred_at: new Date(input.decidedAt).toISOString() });
    console.log(` 🎮 [planner-provenance] [recorded] child=${input.childId} homework=${input.homeworkId} decision=${input.decisionId} model=${input.provenance.modelId ?? "unknown"}`);
  });
}

/** A committed decision's full request copies, gzipped in place and kept (contract 70; S39 measured ~50 MB a day). */
export function compressRequestCopies(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let compressed = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".request.json")) continue;
    const file = path.join(dir, name);
    fs.writeFileSync(`${file}.gz.tmp`, zlib.gzipSync(fs.readFileSync(file)));
    fs.renameSync(`${file}.gz.tmp`, `${file}.gz`);
    fs.unlinkSync(file);
    compressed += 1;
  }
  return compressed;
}
