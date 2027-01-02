import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import express, { type Express } from "express";
import { WebSocketServer } from "ws";
import { chromium, type Browser, type Page } from "playwright";
import { registerBonusRoutes } from "../../bonus/bonusRoutes";
import { appendBonusEvent, writeBonusState } from "../../bonus/bonusStore";

/**
 * The real kiosk web app with a stand-in server, for walking her screens (feat/way-back). Two invented children, no
 * paid service: the voice socket, her packet and her tutor door are recorded answers. It keeps what the kiosk sent.
 */
export type LabMessage = { socket: number; type: string; child?: string; [key: string]: unknown };
export type LabBoard = "board" | "first-check" | "waiting" | "no-doors" | "missing" | "never-loads";
export const LAB_CHILDREN = ["Moss", "Fern"] as const;
const LAB_GAMES = ["game:space-invaders", "game:chess"];
const WORDS = ["lantern", "pebble", "meadow"];

const theme = { background: { type: "solid", value: "#16324f" }, palette: { path: "#ffffff", completed: "#34d399", available: "#38bdf8", locked: "#64748b", current: "#facc15", preview: "#a78bfa", text: "#ffffff", panel: "#0f172a" } };

function packet(childId: string, board: LabBoard, domain: string, answered: string[], subjects: readonly string[]) {
  const homeworkId = `hw-${childId}-${domain}`, check = board === "first-check" && domain === "spelling";
  const stops = [
    { id: "radar", type: "word-radar", title: "Word stop", targets: WORDS, wordRadarConfig: { recallMode: "visible_read", inputMode: "keyboard", showTimer: false } },
    { id: "space", type: "speed-catcher", title: "Space stop", targets: WORDS },
  ];
  const nodePlan = stops.map((stop) => ({ ...stop, activityId: stop.type, difficulty: 1, source: "chart_planner" }));
  return {
    subjects: board === "no-doors" ? [] : subjects.map((name) => ({ domain: name, ready: !(board === "waiting" && name === "spelling"), building: board === "waiting" && name === "spelling", testDate: null, current: name === domain })),
    childChart: {
      childId, identity: { displayName: childId, ttsName: childId },
      companion: { id: "elli", displayName: "Elli", config: { companionId: "elli" } },
      adventureMapProfile: { defaultLayoutPreset: "horizontal-adventure-spine", companionSlot: "none", agencyNotes: [], visualStyleNotes: [], staminaNotes: [] },
      learningCycle: { homeworkId, ...(check ? { boardKind: "probe", lifecycle: "evaluation_ready" } : board === "waiting" && domain === "spelling" ? { lifecycle: "board_generating" } : {}) },
    },
    ...(check ? { spellingDiscovery: { nodeId: "radar", items: WORDS.filter((word) => !answered.includes(word)).map((word) => ({ itemId: word, display: word, acceptedResponses: [word], label: "Spelling", subject: "spelling" })) } } : {}),
    activeSessionPlan: {
      planId: `lab:${childId}:${domain}`, domain, activeHomeworkId: homeworkId, nodePlan,
      adventureBoard: {
        schemaVersion: 1, boardId: `lab:${childId}:${domain}`, planId: `lab:${childId}:${domain}`, childId, domain, title: `${childId} ${domain}`, theme,
        nodes: [{ id: "start", kind: "start", label: "Start", state: "completed", position: { x: 0.12, y: 0.75 } },
          ...stops.map((stop, i) => ({ id: stop.id, kind: stop.type, label: stop.title, state: "available", position: { x: 0.4 + i * 0.3, y: 0.5 }, activityId: stop.type, wordRadarConfig: stop.wordRadarConfig, action: { type: "launch-activity", payloadId: stop.id } }))],
        edges: [{ id: "e1", from: "start", to: "radar" }, { id: "e2", from: "radar", to: "space" }],
      },
    },
  };
}

/** The kiosk web app, built once and served as the kiosk serves it; public files stay where they are. */
export async function buildKioskWeb(outDir: string): Promise<void> {
  const web = path.join(process.cwd(), "web"), cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-vite-cache-"));
  process.env.VITE_SUNNY_RUNTIME_CONFIG = JSON.stringify({ subject: "homework", sessionMode: "real", previewMode: "off", nodeAccess: "normal", voiceMode: "normal", childId: null, homeworkDomain: "reading" });
  try {
    const viteModule = await import(pathToFileURL(path.join(web, "node_modules/vite/dist/node/index.js")).href);
    await viteModule.build({
      configFile: false, root: web, cacheDir, logLevel: "error", publicDir: false, esbuild: { jsx: "automatic" },
      css: { postcss: { plugins: [require(path.join(web, "node_modules/tailwindcss"))({ content: [path.join(web, "src/**/*.{js,ts,jsx,tsx}")] })] } },
      build: { outDir, emptyOutDir: true, minify: false, reportCompressedSize: false, rollupOptions: { external: [/^\/bonus\//], onwarn: () => {} } },
    });
  } finally { delete process.env.VITE_SUNNY_RUNTIME_CONFIG; fs.rmSync(cacheDir, { recursive: true, force: true }); }
}

/**
 * Her two tutor doors as the kiosk really runs them (the real routes, the real lesson page), on an invented record in
 * `contextRoot`. The tutor's one call is a recorded lesson, and there is no voice, so nothing is paid for.
 */
function openRealTutorDoors(app: express.Express, contextRoot: string, changeLesson?: (html: string) => string): void {
  const takenAt = "2026-01-05T15:00:00.000Z", check = (skill: "rounding" | "three-digit-subtraction") => ({ skill, checkpoint: "day0" as const, right: 0, total: 10, takenAt, answers: [] });
  const usage = { inputTokens: 0, outputTokens: 0 };
  for (const child of LAB_CHILDREN.map((name) => name.toLowerCase())) {
    writeBonusState({ childId: child, skills: { taught: "rounding", control: "three-digit-subtraction", why: "invented", pickedAt: takenAt }, cycle: null, plan: null, checks: [check("rounding"), check("three-digit-subtraction")], bonuses: [] }, contextRoot);
    appendBonusEvent(child, { at: takenAt, type: "practice_set_answer", skill: "spelling", setId: "spelling-words-lab", itemId: WORDS[0], prompt: WORDS[0], response: "lantrn", correct: false }, contextRoot);
  }
  if (changeLesson) app.use((req, res, next) => {
    const send = res.send.bind(res);
    if (/^\/api\/bonus\/.*\/lesson\//.test(req.path)) res.send = (body) => send(typeof body === "string" ? changeLesson(body) : body);
    next();
  });
  registerBonusRoutes(app, {
    contextRoot, env: { SUNNY_BONUS_NODE: LAB_CHILDREN.join(",") }, now: () => new Date(), loadChart: () => ({}),
    deliver: async (ask) => ({
      ...(ask.firstBonus ? { plan: { plannedBonuses: 1, spacingDays: [0] } } : {}), bet: { plan: "invented", why: "invented", expectedScore: 5 }, usage,
      classroom: { cause: "invented", approach: "invented", steps: [["say", "Let us look at 24.", "warm"], ["drawNumberLine", 20, 30], ["placeHouse", 20], ["placeHouse", 30], ["placeNumber", 24], ["askNumber", "How many ones are in 24?", 4], ["celebrate"]] },
    }),
    pickSkills: async () => ({ taught: "elapsed-time", control: "three-digit-subtraction", why: "invented", usage }),
    grantPrize: () => {}, prizeReady: () => true, alertParent: async () => {},
  });
}

type LabOptions = {
  board?: LabBoard; sessionEndMs?: number; draws3D?: boolean; fatal?: { retryable: boolean };
  /** The pretend child (pretendChild.ts): a web app that is already built, the browser to walk in, and her doors. */
  dist?: string; browser?: Browser; subjects?: readonly string[]; realTutorDoors?: { contextRoot: string; changeLesson?: (html: string) => string };
  /** Real routes, asked before the recorded ones. */ routes?: (app: express.Express) => void; port?: number; /** Hosts the page may load from besides this machine. */ allow?: readonly string[];
};
export async function openWayBackLab(options: LabOptions = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-way-back-"));
  const state = { board: options.board ?? "board" as LabBoard, fatal: options.fatal ?? null, sessionEndMs: options.sessionEndMs ?? 50 };
  const messages: LabMessage[] = [], posts: Array<{ url: string; body: unknown }> = [], open = new Set<number>(), domains: Record<string, string> = {}, answered: Record<string, string[]> = {};
  const app = express();
  app.use(express.json({ limit: "5mb" }));
  app.use((req, _res, next) => { if (req.method === "POST") posts.push({ url: req.url, body: req.body }); next(); });
  options.routes?.(app);
  app.get("/api/companions", (_req, res) => res.json(LAB_CHILDREN.map((childName, i) => ({ childName, companionName: i ? "Matilda" : "Elli", accentColor: "#222222", accentBg: "#ffffff" }))));
  app.get("/api/profile/:child", (_req, res) => res.json({}));
  app.get("/api/child-experience/:child", (req, res) => {
    if (state.board === "never-loads") return; // the kiosk waits
    const child = req.params.child;
    const full = packet(child, state.board, domains[child] ?? "spelling", answered[child] ?? [], options.subjects ?? ["spelling", "reading"]);
    res.json(state.board === "missing" ? { ...full, activeSessionPlan: null } : full);
  });
  app.post("/api/child-experience/:child/subject", (req, res) => { domains[req.params.child] = req.body.domain; res.json({ ok: true, domain: req.body.domain, switched: true }); });
  app.get("/api/rewards/wallet/:child", (_req, res) => res.json({ ownedRewardIds: LAB_GAMES }));
  app.get("/api/child-experience/:child/face-off", (_req, res) => res.json({ available: false, reason: "lab" }));
  if (options.realTutorDoors) {
    app.use((_req, res, next) => { res.set("Access-Control-Allow-Origin", "*"); next(); }); // as the kiosk server does: her lesson's locked frame loads its models across origins
    openRealTutorDoors(app, options.realTutorDoors.contextRoot, options.realTutorDoors.changeLesson);
  }
  // Her tutor door: a three-question check that keeps each answer, as bonusRoutes does.
  const check: Record<string, string[]> = {};
  const questions = [1, 2, 3].map((n) => ({ id: `q${n}`, prompt: `Round ${n}6 to the nearest ten.`, transfer: "near" }));
  app.get("/api/bonus/:child/door/:subject", (_req, res) => res.json({ enabled: false }));
  app.get("/api/bonus/:child", (req, res) => res.json({ enabled: true, meter: { filled: 0, total: 3, unlocked: false }, prize: { id: "game:chess", name: "Chess", previewVideo: "/v.webm", poster: "/p.jpg" },
    phase: "check", checkpoint: "day0", skill: "rounding", items: questions, answered: check[req.params.child] ?? [] }));
  app.post("/api/bonus/:child/answer", (req, res) => { (check[req.params.child] ??= []).push(req.body.itemId ?? req.body.id); res.json({ saved: true, finished: false }); });
  // Each first-check answer is kept as it comes; her packet then holds only the words still to do (childExperiencePacket).
  app.post(/.*/, (req, res) => {
    const attempt = (req.body?.attempt ?? req.body) as { itemId?: string } | undefined, child = String(req.body?.childId ?? req.url.match(/moss|fern/)?.[0] ?? "");
    if (attempt?.itemId && WORDS.includes(attempt.itemId)) (answered[child] ??= []).push(attempt.itemId);
    res.json({ ok: true });
  });
  app.use("/api", (_req, res) => { res.status(404).json({ error: "not_in_the_lab" }); });
  const server = app.listen(options.port ?? 0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as { port: number };
  const ws = new WebSocketServer({ server, path: "/ws" });
  let sockets = 0;
  ws.on("connection", (socket) => {
    const id = ++sockets;
    open.add(id);
    const send = (body: unknown) => { if (socket.readyState === 1) socket.send(JSON.stringify(body)); };
    socket.on("close", () => { open.delete(id); messages.push({ socket: id, type: "(closed)" }); });
    socket.on("message", (data) => {
      const message = JSON.parse(String(data)) as { type: string };
      messages.push({ ...message, socket: id });
      if (message.type === "start_session") {
        if (state.fatal) { send({ type: "error", message: "Recorded outage", fatal: true, retryable: state.fatal.retryable, code: "session_start_failed" }); return; }
        const child = (message as { child?: string }).child ?? "";
        send({ type: "session_started", childName: child, companionName: "Elli", voiceSessionId: `lab-${id}`, sessionId: `lab-${id}`, companion: { companionName: "Elli", accentColor: "#222222", accentBg: "#ffffff" } });
        send({ type: "session_boot_ready" });
      }
      if (message.type === "end_session" && state.sessionEndMs >= 0) setTimeout(() => send({ type: "session_ended", summary: "done", duration_ms: 1 }), state.sessionEndMs);
    });
  });
  const web = path.join(process.cwd(), "web"), built = options.dist ?? path.join(root, "web");
  if (!options.dist) await buildKioskWeb(built);
  app.use(express.static(built), express.static(path.join(web, "public")));
  app.get(/.*/, (_req, res) => { res.sendFile(path.join(built, "index.html")); });
  const browser = options.browser ?? await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(options.draws3D ? ["--use-angle=metal"] : ["--disable-3d-apis"])] });
  const url = `http://127.0.0.1:${port}/`;
  const errors: string[] = [], logs: string[] = [];
  const newPage = async (input: { reducedMotion?: boolean; width?: number; height?: number } = {}): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width: input.width ?? 1280, height: input.height ?? 720 }, reducedMotion: input.reducedMotion === false ? "no-preference" : "reduce" });
    page.setDefaultTimeout(20_000);
    page.on("pageerror", (error) => { if (options.draws3D || !/WebGL/.test(error.message)) errors.push(error.message); }); // no 3D here, so a figure that cannot be drawn is expected
    page.on("console", (line) => logs.push(line.text()));
    // Nothing leaves this machine.
    await page.route((target) => !["127.0.0.1", "localhost", ...(options.allow ?? [])].includes(target.hostname), (route) => route.abort());
    return page;
  };
  const close = async () => {
    await browser.close();
    ws.clients.forEach((socket) => socket.terminate());
    await new Promise<void>((resolve) => ws.close(() => resolve()));
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  };
  return { url, state, messages, posts, open, answered, check, domains, errors, logs, newPage, close };
}
