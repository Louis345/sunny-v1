# Spelling Creative Sandbox

Can an AI model build a spelling game that a child enjoys and learns from? And which model does it best, for the money?

Every model gets the same ask for the same pretend child: her profile and her 10 spelling words. Each model builds one playable spelling game, a self-contained HTML page.

Code checks each game in a real browser:
- it loads;
- it reaches nothing outside;
- the words stay hidden at the start;
- a robot's typed answer gets reported.

A game that fails the safety checks shows as "did not build" and is never playable.

The kids' page keeps it simple:
1. Tap your name.
2. Play one game at a time, full screen, in an order of your own. Tap Next when you've had enough.
3. See the games as big pictures and tap the one you want to play again.

Code records every answer, the time played, and whether she finished or stopped early. **Grown-ups** (bottom corner on the names screen, answer 7 × 8) opens picks, scores, **Reveal** (model, cost, tokens, every check), **Download results** and **Clear**.

A model that wins here reaches Sunny only on the owner's green light.

## Boss bench (2026-12-06): any company's model, spelling and math

`--set=boss` asks each model for a **Boss**: the finale where everything she practiced comes together in one intense,
rewarding fight. Any public library from cdn.jsdelivr.net, unpkg.com or cdnjs.cloudflare.com may be used (three.js for
3D); nothing else outside. The ask lists the Quest and Boss games she already has and says: make something new.

- **Contestants:** Claude models (`ANTHROPIC_API_KEY`), `gpt-*` (`OPENAI_API_KEY`) and `gemini-*` (`GEMINI_API_KEY`),
  all at effort `high`. A model without a price in `providers.ts` never runs, so the cost column never shows a false $0.
- **Math:** a child file with `"subject": "math"`, a `skill` and `problems` (`itemId`, `display`, `answer`); games read
  them from `GAME_PARAMS.itemBindings` and report `domain: "math"`.
- **Anonymous children:** ids `ila` and `reina` are refused from any source. `_banned.json` in the children folder lists
  terms (names, birth dates, medical details) that stop the run before any model is asked if they appear in an ask.
  A child file's `player` is the name on the kids' page only; it is never sent to a model.
- **Judged on:** her face after each game (🔥 👍 😴) and her pick (engagement), her answers (knowledge transfer),
  grown-up 1–5 scores for creativity and graphics, and cost per game. The kids see each maker's name.

```bash
npx tsx experiments/spelling-creative-sandbox/sandbox.ts --set=boss --children=$HOME/SunnyBench/children \
  --models=claude-sonnet-5-5,claude-opus-5-5,claude-fable-5-2,gpt-6.2-sol,gemini-4-neon \
  --pickers=Ila,Reina,Saori,Dad --max-cost-usd=40 --max-tokens=2000000
npx vitest run -c experiments/spelling-creative-sandbox/vitest.config.ts
```

```bash
# $0: a fake built-in game, no network
npx tsx experiments/spelling-creative-sandbox/sandbox.ts --dry

# Test sets: --set=plain (default), goal (an exciting goal), painted (the goal plus a Grok painting per game)
npx tsx experiments/spelling-creative-sandbox/sandbox.ts --dry --set=painted --cases=wrestler

# Re-run the checks on saved games and rebuild the page, no model call
npx tsx experiments/spelling-creative-sandbox/sandbox.ts --recheck=outputs/spelling-creative-sandbox/<run>

# Paid: one game per model per child; stops before the next child once the token cap is reached
npx tsx experiments/spelling-creative-sandbox/sandbox.ts \
  --models=claude-sonnet-5,claude-sonnet-5-5,claude-opus-5-5 \
  --cases=potter,wrestler,no-soul-file --pickers=Ila,Reina,Saori --max-tokens=250000
```

**Play with Elli's voice:** serve a run, then open http://127.0.0.1:8930/ on this Mac. Games speak through Sunny's `narration_request`, and the server says each line in Elli's ElevenLabs voice. Each line is saved in the run's `voice/` folder, so it's paid for once; `--max-new-lines` (default 300) caps new lines per start. Without a key, or opened as a plain file, the browser voice stands in.

```bash
npx tsx experiments/spelling-creative-sandbox/serve.ts --run=outputs/spelling-creative-sandbox/<run>
```

Every game runs with Sunny's own game contract (`web/public/games/_contract.js`) inlined, with the pretend child's words filled in. Games report answers with `fireAttemptEvent`, finish with `sendNodeComplete`, and mark big moments with `fireCompanionEvent` (these are listed for grown-ups; Elli doesn't react to them live yet). Older games that call the browser voice are heard in Elli's voice too.

The output goes to `outputs/spelling-creative-sandbox/<run>/` (git-ignored):
- `index.html`, the play page;
- each game's own HTML file;
- `run.json`.

Other details:
- **Picks and answers** stay in that browser, so play and review in the same one. **Download results** saves them as JSON.
- **Cases** are fictional (`cases.ts`). The script refuses a real child's id among them.
- **Real children** come only from child files the owner copies into a folder outside the repo: `--children=<folder>` reads `<id>.json` files shaped like `SandboxChild`, with an optional `history` (how she has played Sunny's games). The sandbox never opens a chart and never writes back; the run folder holds the ask, so it stays on this Mac (git-ignored).
- **The bar:** `--bar=web/public/games/monster-stampede.html` shows every model a Sunny game the child replays, with the rule to match its energy but invent something new.
- **Same footing for every model:** each is asked at effort `high` through Sunny's `requestForModel` (`src/engine/plannerTransport.ts`).
- **Prices** come from the Claude API model table (cached 2026-10-06).
