# Companion/tutor evals

Runner only. **No child data in this folder or anywhere in the repo.** Golden cases, the parents' rubric text,
results and transcripts live in the private folder `~/SunnyEvals/` (override with `SUNNY_EVALS_DIR`).

- `rubric.ts` — rubric format: criteria keys per group, who scores each (`judge`, `code`, `parent`), strict judge schema.
- `checks.ts` — deterministic checks (no model): length, exact/near repeats, name spelling, spoken lists, spoken
  planning notes, promise phrases, and the prompt-leak scan.
- `judge.ts` — runner. Judge = `claude-fable-5-1`, a different model from the companions it grades.

```bash
npx tsx evals/judge.ts baseline --estimate   # prints the cost estimate, spends nothing
npx tsx evals/judge.ts baseline              # judge every real historical reply
npx tsx evals/judge.ts after                 # regenerate Conversation + Honesty replies with today's prompts, then judge
```

Every run first checks that no case text appears in `src/prompts`, `src/souls` or `src/companions` (golden cases are
never few-shot examples) and refuses to start if the estimate exceeds `EVAL_BUDGET_USD` (default $10); it also stops
mid-run if real spend passes it.

## Stuck moments (2026-12-02)

What the companion says when the child is stuck on one item, scored by code against the parents' answer key.

- `stuck.ts` — pure scoring: coaches the word that is playing, points at her real error (the key's own phrases),
  short (25 words), no repeated advice (word for word or reworded), and a whole word spelled aloud (reported only).
- `stuckReplay.ts` — runner. Reads `stuck-moments-<set>.json` and `answer-key-<set>.json` from the private folder
  (`STUCK_SET`, default `2026-12-02`) and writes results to `results/` there.

```bash
npx tsx evals/stuckReplay.ts history            # score the replies she really gave; no model, free
npx tsx evals/stuckReplay.ts live --estimate    # build every request and print the cost; spends nothing
npx tsx evals/stuckReplay.ts live               # paid: today's companion answers each moment, then code scores it
npx tsx evals/stuckReplay.ts rescore <results.json>   # free: score saved replies again after the key or scorer changed
npx tsx evals/stuckReplay.ts live --variant <name>    # paid: the same replay with one what-if applied
```

A what-if is a private file, `variants/<name>.json` in the evals folder: `{ note, swaps: [{ find, replace }], contextFact, contextFactAfterMisses, speechRate, tryDifference }`.
`swaps` change text in her instructions for this replay only; `contextFact` adds one fact beside each turn;
`speechRate` is the speaking pace already saved for the child (0.7 to 1.2); `tryDifference: true` adds, on spelling
turns, how her latest wrong try differs from the word, letter by letter, worked out by code;
`contextFactAfterMisses: 2` adds `contextFact` only on turns where the child already has two wrong tries. Nothing in
the product changes, and a swap whose text is no longer in her instructions stops the run. Compare a what-if with a
plain `live` run made on the same code.

Point `DOTENV_CONFIG_PATH` at the env file that holds the API key. Inside a Claude Code shell, run it with
`env -u ANTHROPIC_BASE_URL`: that shell's API address makes every call fail with a 404. To match the kiosk, pass the
kiosk's voice settings (`SUNNY_VOICE_MODEL`, `SUNNY_VOICE_THINKING`) explicitly; a dev env file may differ.

A live turn uses the product's own builders (session prompt, board snapshot, her tries on the open item,
`buildActivityCompanionContext`, `runAgent`), so it follows the product as it changes. It has no chart: no care plan,
memory, tutor plan or earlier talk. Where she really spoke, each real reply is one turn; where she was silent, the
replay calls her once after the second miss. Speaking pace and praise after a right answer are not scored here.

## Persona replay (2026-11-22)

The AFTER replay sends the companion's current base soul, individual soul, personality, spoken-turn and expression
rules (homework, `SUNNY_VOICE_MODEL`, default `claude-sonnet-5`) or `buildShowroomTalkSystemPrompt` (FaceTime,
`SUNNY_COMPANION_TALK_MODEL`, default `claude-sonnet-4-5`). It does not include the care plan, live tools or the
board snapshot, so it tests the persona and rules, not the full live context.
