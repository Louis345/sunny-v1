import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { plannerDecisionProvenance, recordPlannerDecisionProvenance } from "./plannerProvenance";

// Contract 70: each saved Planner decision names the model that made it and hashes of what it was asked, so a year
// from now the question can be matched to the answer even after the full request copies are gone.
let root: string;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const H1 = "a".repeat(64), H2 = "b".repeat(64);
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "planner-provenance-")); });
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });
const write = (file: string, value: unknown) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value)); };

it("a tools decision names the last turn's request, its model and the question's prompt", () => {
  const dir = path.join(root, "draft");
  write(path.join(dir, "progression-decision-r3-tools.question.json"), { prompt: "What next for her?", model: "claude-opus-5-5", facts: {} });
  write(path.join(dir, "provider-receipts", "progression-decision-r3-tools-turn-1.stage.json"), { requestHash: H1 });
  write(path.join(dir, "provider-receipts", "progression-decision-r3-tools-turn-2.stage.json"), { requestHash: H2 });
  write(path.join(dir, "provider-receipts", `${H2}.json`), { status: "received", model: "claude-opus-5-5" });
  expect(plannerDecisionProvenance(dir, "progression-decision-r3")).toEqual({ modelId: "claude-opus-5-5", promptHash: sha("What next for her?"), requestHash: H2, turns: 2 });
});

it("a single-call decision hashes its frozen request's prompt; no receipts means no provenance", () => {
  const dir = path.join(root, "draft");
  expect(plannerDecisionProvenance(dir, "progression-decision-r1")).toBeUndefined();
  const request = { model: "claude-sonnet-5", system: "You are the tutor.", messages: [{ role: "user", content: "Her record." }] };
  write(path.join(dir, "progression-decision-r1.request.json"), { request, snapshot: null, policy: {} });
  write(path.join(dir, "provider-receipts", "progression-decision-r1.stage.json"), { requestHash: H1 });
  expect(plannerDecisionProvenance(dir, "progression-decision-r1")).toEqual({ modelId: "claude-sonnet-5",
    promptHash: sha(JSON.stringify({ system: request.system, messages: request.messages })), requestHash: H1, turns: 1 });
});

it("the decision's provenance goes into her chart once, and a broken chart never throws", () => {
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  openChart("lab-child").close();
  const input = { childId: "lab-child", homeworkId: "hw-1", decisionId: "hw-1:r3", decidedAt: "2026-12-03T15:00:00.000Z",
    provenance: { modelId: "claude-opus-5-5", promptHash: H1, requestHash: H2, turns: 2 } };
  recordPlannerDecisionProvenance(input);
  recordPlannerDecisionProvenance(input);
  const db = openChart("lab-child", { readonly: true });
  const rows = exportEvents(db).filter(row => row.type === "planner.decision_recorded");
  db.close();
  expect(rows).toHaveLength(1);
  expect(rows[0].payload).toEqual({ homeworkId: "hw-1", decisionId: "hw-1:r3", decidedAt: "2026-12-03T15:00:00.000Z", modelId: "claude-opus-5-5", promptHash: H1, requestHash: H2, turns: 2 });
  fs.mkdirSync(path.join(root, "charts", "lab-broken.db"));
  expect(() => recordPlannerDecisionProvenance({ ...input, childId: "lab-broken" })).not.toThrow();
});

it("a committed decision's full request copies are compressed and kept, never deleted", async () => {
  const { compressRequestCopies } = await import("./plannerProvenance");
  const zlib = await import("node:zlib");
  const dir = path.join(root, "provider-diagnostics");
  write(path.join(dir, `${H1}.attempt-1.request.json`), { context: { messages: ["her whole record"] } });
  expect(compressRequestCopies(dir)).toBe(1);
  expect(compressRequestCopies(dir)).toBe(0);
  expect(fs.existsSync(path.join(dir, `${H1}.attempt-1.request.json`))).toBe(false);
  const kept = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, `${H1}.attempt-1.request.json.gz`))).toString("utf8"));
  expect(kept).toEqual({ context: { messages: ["her whole record"] } });
});
