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

A what-if is a private file, `variants/<name>.json` in the evals folder: `{ note, swaps: [{ find, replace }], contextFact, contextFactAfterMisses, speechRate }`.
`swaps` change text in her instructions for this replay only; `contextFact` adds one fact beside each turn;
`speechRate` is the speaking pace already saved for the child (0.7 to 1.2);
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

## Does she listen (2026-12-28, contract 93)

Fourteen cases, invented wording, every companion.

- `listening.test.ts` — the turn half, no model: the real turn code with the speech service's events and real timings.
  Stops in eight phrasings on a board and at a tutor door, a stop while she thinks, "wait", "no" as an answer, her own
  voice in the room, a child who goes on mid-thought, a report during a check. Runs with the other tests.
- `listeningReplay.ts` — the words half: a fault on a board, a fault in a tutor lesson, something that may be no bug, a
  report used as a way out of the work, talk meant for someone else, "you talk too much". Code checks that the note was
  saved and the length; a second model reads only the wording. The pass marks are in the file, written before the first run.

```bash
npx vitest run evals/listening.test.ts                       # free
npx tsx evals/listeningReplay.ts --times 3 --label after     # by hand, on the Claude subscription; it never uses a key
```

To score an older version, copy both files into a checkout of it and run them there. `claude -p` cannot carry the
product's tools, so she writes a tool call as a line; whether she calls the real tool as often is seen only on the kiosk.

## Does she know what she can do (2026-12-29)

A child asked her companion to mute herself; she said she could not, though her tool can. Every companion, every screen,
invented wording. What she can do is said in one place, the tool's own description, written from the registry. The abilities are read from the tools the product really builds (`abilities.ts`), so a new one is covered
the day it is added; a line for it in `ASKS` only makes the asking more natural.

- `abilities.test.ts` — no model: on each screen, every companion is told each thing her tools can do there. Runs with the
  other tests.
- `abilitiesReplay.ts` — asks her. She passes when she calls the tool and does not say she cannot; for something truly out of
  reach on that screen, when she does not pretend. `abilityTools.mjs` hands her the real tool names, descriptions and shapes.

```bash
npx vitest run evals/abilities.test.ts                                      # free
npx tsx evals/abilitiesReplay.ts --set mute --times 3 --label after         # every companion, hallway and call
npx tsx evals/abilitiesReplay.ts --set reach --times 1                      # what she truly cannot do
npx tsx evals/abilitiesReplay.ts --set every --times 1                      # each other ability, two companions
```

By hand, on the Claude subscription; `--estimate` prints the number of calls. The child has no chart here and each turn has
no earlier talk, so what she says after a long conversation is seen only on the kiosk.

## Persona replay (2026-11-22)

The AFTER replay sends the companion's current base soul, individual soul, personality, spoken-turn and expression
rules (homework, `SUNNY_VOICE_MODEL`, default `claude-sonnet-5`) or `buildShowroomTalkSystemPrompt` (FaceTime,
`SUNNY_COMPANION_TALK_MODEL`, default `claude-sonnet-4-5`). It does not include the care plan, live tools or the
board snapshot, so it tests the persona and rules, not the full live context.
