import { loadSunnyRuntimeEnvironment } from "./scripts/sunnyMenu";
import { installClaudeUsageLog } from "./server/claudeUsageLog";
// Every Claude call logs its tokens (BUGS.md S25); installed before any part of Sunny can call.
installClaudeUsageLog();
import { replayHeldCompletions, runStartupCheck } from "./engine/sunnyHealth";
import { readChildrenConfig } from "./profiles/childrenConfig";
loadSunnyRuntimeEnvironment();
import "./server/server";
import express from "express";
import cors from "cors";
import path from "path";
import { createServer } from "http";
import { WebSocketServer } from "ws";
import { recoverAfterSleep, runStartupRecovery, setupRoutes } from "./server/routes";
import { registerBonusRoutes } from "./bonus/bonusRoutes";
import { handleWsConnection } from "./server/ws-handler";
import { openKioskCharts } from "./chart/kioskLifecycle";
import { endActiveVoiceSessions } from "./server/voice-session-registry";
import { saveAllOpenTries } from "./server/openTriesAtSessionEnd";
import { setupWardrobeAssetRoute } from "./server/wardrobeAssetRoute";
import { requiredSettingsReport } from "./server/requiredSettings";
import { installServerLogFile } from "./server/serverLogFile";
import { recoverUnendedSessions } from "./server/sessionLedger";
import { usageContextMiddleware } from "./server/usageContext";
import { defaultSessionLogRoot } from "./server/session-debug-recorder";
import { startKeepAwake } from "./server/keepAwake";
import { machineSleep } from "./engine/machineSleep";

const PORT = parseInt(process.env.PORT || "3001", 10);
const isKiosk = process.argv.includes("--kiosk");
const serveStatic = process.argv.includes("--serve-static");

// A dated, timed copy of everything printed, kept seven days: a restart no longer erases the evidence (2026-11-10).
installServerLogFile({ dir: path.join(process.cwd(), "logs", "server") });
// Say up front whether every required setting is present, so a missing one is seen before a session starts.
console.log(requiredSettingsReport().line);
// REL-05: the Mac must not sleep while Sunny serves (a slept kiosk cut off a board build).
startKeepAwake();
// A closed lid sleeps the Mac anyway: notice it, and once it is properly awake pick up what it cut off.
machineSleep.onWake(recoverAfterSleep);
machineSleep.start();
// Validate/open the declared charts before accepting any HTTP or kiosk traffic.
const charts = openKioskCharts(process.env, undefined, isKiosk);
// Contract 70: a session that started but never finalized (crash, kill, power) is closed at its last event.
try { recoverUnendedSessions(defaultSessionLogRoot()); }
catch (error) { console.error(" 🎮 [session-ledger] [recovery] [failed]", error); }
const app = express();
app.use(cors());
app.use(express.json({ limit: "18mb" }));
// Contract 70: a request that names a child bills its Claude calls and voice to her (and her open session).
app.use(usageContextMiddleware);

app.get("/api/chart/status", (_req, res) => res.json({...charts.status(), learningEventsConnected: charts.status().connection === "open"}));
setupRoutes(app);
// The bonus experiment (docs/tickets/bonus-node-ticket.md): one hook; off unless SUNNY_BONUS_NODE lists the child.
registerBonusRoutes(app);

// Without the built SPA, `web/public` has no index.html — send `/` straight to the world PoC.
if (!serveStatic) {
  app.get("/", (_req, res) => {
    res.redirect(302, "/worlds/proof-of-concept.html");
  });
}

// Outfit files (local, git-ignored) at the address the app requests them; before the SPA fallback.
setupWardrobeAssetRoute(app);

// Serve built frontend in production (--serve-static flag)
if (serveStatic) {
  const distPath = path.resolve(process.cwd(), "web/dist");
  app.use(express.static(distPath));

  // SPA fallback — serve index.html for all non-API routes (Express 5 uses named wildcard)
  app.get("/{*path}", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.sendFile(path.join(distPath, "index.html"));
  });
}

const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

wss.on("connection", (ws, req) => {
  handleWsConnection(ws, req);
});

httpServer.listen(PORT, () => {
  console.log(`\n  🌟 Project Sunny server on http://localhost:${PORT}`);
  // Before any child sits down: every record can still accept a save, and answers held from a refused save are replayed.
  try {
    const childIds = Object.keys(readChildrenConfig().childCompanionIds ?? {});
    runStartupCheck(childIds);
    for (const childId of childIds) replayHeldCompletions(childId);
  } catch (error) {
    console.error(" 🎮 [startup-check] [failed] reason=", error instanceof Error ? error.message : String(error));
  }
  // Paid builds and decisions wait until startup is ready; they never run during boot (REL-04).
  try { runStartupRecovery(); }
  catch (error) { console.error(" 🎮 [startup-recovery] [failed] reason=", error instanceof Error ? error.message : String(error)); }
  console.log(`  📡 WebSocket at ws://localhost:${PORT}/ws\n`);

  if (serveStatic) {
    console.log("  📁 Serving static frontend from web/dist\n");
  } else {
    console.log(
      `  🗺️  World PoC: http://localhost:${PORT}/ → /worlds/proof-of-concept.html\n`
    );
  }
  if (isKiosk) {
    console.log(
      "  🖥️  Kiosk mode enabled — Chromium launch coming in Phase 3\n"
    );
  }
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`  🛑 Shutting down (${signal})...`);

  let exitCode = 0;
  try {
    saveAllOpenTries(`shutdown-${Date.now()}`); // first: the launcher force-kills a slow shutdown after seconds
    await endActiveVoiceSessions();
    wss.close();
    httpServer.close();
  } catch (error) {
    exitCode = 1;
    console.error(" 🎮 [server] [shutdown] [failed]", error);
  } finally {
    try { charts.close(); }
    catch (error) { exitCode = 1; console.error(" 🎮 [chart] [shutdown] [failed]", error); }
  }

  process.exit(exitCode);
}

process.on("SIGINT", () => { void shutdown("SIGINT").catch((error) => { console.error(" 🎮 [server] [shutdown] [failed]", error); process.exit(1); }); });
process.on("SIGTERM", () => { void shutdown("SIGTERM").catch((error) => { console.error(" 🎮 [server] [shutdown] [failed]", error); process.exit(1); }); });
