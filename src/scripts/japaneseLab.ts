import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express, { type Express } from "express";

/**
 * Try the Japanese track without a real child: the real kiosk app and the real tutor-door code, with an invented child
 * (Moss), records in a temporary folder, a day you can move, and no paid call. `npm run sunny:japanese:lab`, then open
 * the address it prints. `--walk` plays two weeks of it in a browser by itself and leaves pictures in outputs/japanese-lab.
 */
const CHILD = "moss", DAY_MS = 86_400_000;
process.env.SUNNY_FAMILY_TIME_ZONE ??= "America/New_York";

export async function openJapaneseLab(options: { port?: number; draws3D?: boolean } = {}) {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sunny-japanese-lab-")), "src", "context");
  process.env.SUNNY_CHART_DIR = path.join(root, "charts");
  const { openChart } = await import("../chart/db"), { registerBonusRoutes } = await import("../bonus/bonusRoutes");
  const { readBonusEvents, writeBonusState } = await import("../bonus/bonusStore"), { openWayBackLab } = await import("./fixtures/wayBackLab");
  let moved = 0;
  const now = () => new Date(Date.now() + moved), events = () => readBonusEvents(CHILD, root) as Record<string, any>[];
  const begin = () => {
    fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(path.join(root, "charts"), { recursive: true }); moved = 0;
    openChart(CHILD).close(); writeBonusState({ childId: CHILD, cycle: null, plan: null, checks: [], bonuses: [] } as never, root);
  };
  begin();
  const results = () => {
    const answers = events().filter((row) => row.type === "practice_set_answer"), recall = events().find((row) => row.type === "game_recall_graded"); const proof = events().filter((row) => row.type === "reading_proof_graded").at(-1) as Record<string, any> | undefined;
    return { day: now().toDateString(), answered: answers.length, right: answers.filter((row) => row.correct).length, stars: readStars(), mysterySolved: events().some((row) => row.type === "track_game_done"), prizePicked: events().find((row) => row.type === "prize_picked")?.prizeId, recall, proof };
  };
  const readStars = () => events().filter((row) => row.type === "door_star" || row.type === "star_lit").length;
  const routes = (app: Express) => {
    app.get("/lab", (_req, res) => {
      const seen = results(), r = seen.recall, row = (name: string, side: any) => `<tr><td>${name}</td><td>${side.before.right} of ${side.before.asked}</td><td>${side.after.right} of ${side.after.asked}</td></tr>`;
      res.send(`<!doctype html><meta name="viewport" content="width=device-width"><title>Japanese test lab</title><body style="font:20px/1.5 system-ui;max-width:640px;margin:40px auto;padding:0 20px;background:#fff8ec;color:#2b2440"><style>a{display:inline-block;margin:6px 8px 6px 0;padding:14px 22px;border-radius:14px;background:#27305e;color:#fff;text-decoration:none;font-weight:700}td,th{padding:6px 18px 6px 0;text-align:left}</style>
        <h1>Japanese test lab</h1><p>Moss is a pretend child. Nothing here touches a real child.</p><p><b>It is ${seen.day}.</b> ${seen.answered} answers, ${seen.right} right. Mystery: ${seen.mysterySolved ? "solved" : "not solved yet"}. Prize picked: ${seen.prizePicked?.replace("game:", "") ?? "none yet"}.</p>
        <p><a href="/">Play as Moss</a><a href="/lab/days/1">Next day</a><a href="/lab/days/3">3 days later</a><a href="/games/ninja-neko.html">Prize: Ninja Neko</a><a href="/games/kingyo-sukui.html">Prize: Kingyo Sukui</a><a href="/lab/again" style="background:#a33b20">Start over</a></p>
        ${seen.proof ? `<h2>Is Sunny teaching her to read?</h2><p><b>${{ ahead: "Yes: the letters Sunny taught are ahead.", "not-shown": "Not shown yet.", "not-tested": "Not a fair test yet." }[seen.proof.verdict as "ahead"]}</b> Taught: reads ${seen.proof.first.read} of ${seen.proof.first.of}. Waiting: reads ${seen.proof.waiting.read} of ${seen.proof.waiting.of}.</p>` : ""}
        ${r ? `<h2>Did the mystery teach her anything?</h2><table><tr><th></th><th>Before the game</th><th>${r.days} days after</th></tr>${row("Words in the game", r.gameWords)}${row("Words not in the game", r.partnerWords)}</table><p><b>${r.enough ? "Enough words to compare." : "Not enough evidence to say."}</b> Only words asked both times are in the table.${r.spoiled.length ? ` Spoiled: ${r.spoiled.join(", ")}.` : ""}</p>` : "<p>The test of the mystery's words comes three days after she solves it.</p>"}</body>`);
    });
    app.get("/lab/days/:n", (req, res) => { moved += Math.max(0, Math.min(30, Number(req.params.n) || 0)) * DAY_MS; console.log(` 🎮 [japanese-lab] [day] [${now().toDateString()}]`); res.redirect("/lab"); });
    app.get("/lab/again", (_req, res) => { begin(); res.redirect("/lab"); });
    app.use("/games", express.static(path.join(process.cwd(), "web/dist/games"))); // the prize games, as built
    registerBonusRoutes(app, { contextRoot: root, env: { SUNNY_BONUS_NODE: CHILD, SUNNY_JAPANESE: CHILD }, now, loadChart: () => ({}), deliver: () => Promise.reject(new Error("no paid call in the lab")), grantPrize: () => {}, prizeReady: () => true } as never);
  };
  const lab = await openWayBackLab({ subjects: ["spelling", "math"], routes, port: options.port, draws3D: options.draws3D ?? true, allow: ["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"] });
  return { ...lab, events, results, later: (days: number) => { moved += days * DAY_MS; }, close: async () => { await lab.close(); fs.rmSync(path.resolve(root, "..", ".."), { recursive: true, force: true }); } };
}

if (require.main === module) {
  const walk = process.argv.includes("--walk");
  openJapaneseLab({ port: walk ? undefined : Number(process.env.PORT) || 6190 }).then(async (lab) => {
    if (walk) { const { walkJapaneseLab } = await import("./japaneseLabWalk"); await walkJapaneseLab(lab).finally(() => lab.close()); return; }
    console.log(`\n 🎮 [japanese-lab] [ready] open ${lab.url}lab   (Ctrl+C to stop)\n`);
    process.on("SIGINT", () => { lab.close().catch((error: unknown) => console.error(" 🎮 [japanese-lab] [close] [failed]", error)).finally(() => process.exit(0)); });
  }).catch((error: unknown) => { console.error(" 🎮 [japanese-lab] [failed]", error); process.exit(1); });
}
