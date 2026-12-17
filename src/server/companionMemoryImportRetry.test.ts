import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * Review S4 (12/16 branch): the one-time move of old companion memory into her chart was marked done before it ran, so a
 * busy chart or a failed row meant her old memory was missing from every prompt until a restart. Done only on success;
 * a failure is retried on the next read (a bounded number of times). Invented child only.
 */
vi.mock("../chart/companionMemory", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../chart/companionMemory")>();
  return { ...actual, writeCompanionMemoryRows: vi.fn(actual.writeCompanionMemoryRows) };
});

const CHILD = "lab-sorrel";
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "import-retry-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  const dir = path.join(root, "src", "context", CHILD, "companion_care");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "elli.json"), JSON.stringify({ version: 1, childId: CHILD, companionId: "elli",
    memory: { firstMetAt: "2026-10-01T12:00:00.000Z", lastSessionSummary: "Kites.", relationshipFacts: ["She flies kites."] }, updatedAt: "2026-11-01T18:00:00.000Z" }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

it("retries a failed import on the next read and stops once it succeeds", async () => {
  const chart = await import("../chart/companionMemory");
  const { ensureCompanionMemoryImported } = await import("./companionMemoryImport");
  const { readCompanionCareMemoryForPrompt } = await import("./companionInteractionMemory");
  const write = vi.mocked(chart.writeCompanionMemoryRows);
  write.mockReturnValueOnce({ written: 0, duplicates: 0, failed: 1 });
  const log = vi.spyOn(console, "log");
  ensureCompanionMemoryImported(CHILD, { rootDir: root });
  expect(log.mock.calls.flat().join("\n")).toMatch(/\[companion-memory\] \[import\] \[retry_next_read\] child=lab-sorrel/);
  expect(readCompanionCareMemoryForPrompt(CHILD, "elli", { rootDir: root })?.lastSessionSummary).toBe("Kites.");
  const calls = write.mock.calls.length;
  ensureCompanionMemoryImported(CHILD, { rootDir: root });
  expect(write.mock.calls.length).toBe(calls);
});

it("gives up after a bounded number of failed tries", async () => {
  const chart = await import("../chart/companionMemory");
  const { ensureCompanionMemoryImported } = await import("./companionMemoryImport");
  const write = vi.mocked(chart.writeCompanionMemoryRows);
  write.mockReturnValue({ written: 0, duplicates: 0, failed: 1 });
  const dir = path.join(root, "src", "context", "lab-sorrel-2", "companion_care");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(root, "src", "context", CHILD, "companion_care", "elli.json"), path.join(dir, "elli.json"));
  for (let read = 0; read < 10; read++) ensureCompanionMemoryImported("lab-sorrel-2", { rootDir: root });
  expect(write.mock.calls.length).toBeGreaterThan(1);
  expect(write.mock.calls.length).toBeLessThanOrEqual(3);
  write.mockReset();
});
