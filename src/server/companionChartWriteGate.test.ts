import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * Review S5 (12/16 branch): companion memory rows and companion notes were written to SUNNY_CHART_DIR whatever the run
 * was: a stateless or preview run, a certification run, or the showroom (no child) all wrote into the chart folder,
 * which on a kiosk is the real one. They now follow the same rule as other chart writers. Invented child only.
 */
let root: string;
const charts = () => path.join(root, "charts");
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "chart-gate-"));
  vi.stubEnv("SUNNY_CHART_DIR", charts());
});
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

const turn = (childId: string) => ({ childId, companionId: "elli", callSource: "showroom" as const, relationshipState: "selected" as const, eventType: "companion_talk_completed" as const,
  questionText: "I like kites", companionText: "Nice!", commandCount: 0, visionUsed: false, createdAt: "2026-12-10T18:00:00.000Z" });
const chartFiles = () => (fs.existsSync(charts()) ? fs.readdirSync(charts()).filter(name => name.endsWith(".db")) : []);

it.each([
  ["a stateless run", { SUNNY_STATELESS: "true" }],
  ["a certification run", { SUNNY_CERTIFICATION_RUN_ID: "cert-1" }],
])("writes no companion row or note during %s", async (_label, env) => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const { recordCompanionInteractionEvent } = await import("./companionInteractionMemory");
  const { writeCompanionMemoryRows } = await import("../chart/companionMemory");
  recordCompanionInteractionEvent(turn("lab-tamsin"), { rootDir: root });
  expect(writeCompanionMemoryRows("lab-tamsin", [], "turn")).toBeNull();
  const { noteForCompanion } = await import("./companionCoreTools");
  // A place built before the run's flags were read (persist: true) still writes nothing.
  expect(noteForCompanion({ childId: "lab-tamsin", companionId: "elli", surface: "homework", heardBy: "room_mic", persist: true,
    activityOnScreen: false } as never, { kind: "about_her", text: "She likes kites." })).toMatchObject({ saved: false });
  expect(chartFiles()).toEqual([]);
});

it("never makes a chart for the showroom (no child)", async () => {
  const { recordCompanionInteractionEvent } = await import("./companionInteractionMemory");
  recordCompanionInteractionEvent(turn("showroom"), { rootDir: root });
  expect(chartFiles()).toEqual([]);
});

it("still writes for a live child session", async () => {
  const { recordCompanionInteractionEvent, readCompanionInteractionEvents } = await import("./companionInteractionMemory");
  recordCompanionInteractionEvent(turn("lab-tamsin"), { rootDir: root });
  expect(readCompanionInteractionEvents("lab-tamsin", "elli", { rootDir: root })).toHaveLength(1);
});

it("tests never inherit a chart folder from the shell (the setup file clears it)", async () => {
  vi.unstubAllEnvs();
  expect(process.env.SUNNY_CHART_DIR).toBeUndefined();
});
