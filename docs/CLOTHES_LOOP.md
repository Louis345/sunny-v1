# New clothes every 15 days (owner, 2027-01-01)

**First principle.** She is the judge. An outfit works when she tries it on, works for it, buys it and keeps wearing it.

**Two steps to own one.** A complete outfit is won from a chest first, then bought with coins (`wonFirst` in `src/shared/itemLedger.ts`). Before that she can see it and try it on, never buy it.

**What a run does.** On the 1st and the 16th an AI checks the outfits that are there, then makes at most two new ones. It looks at every outfit on its companion and in the store before it reports.

**What it looks at.** From her record: which outfits she won, bought and still wears, and what she says about clothes. Few children and few outfits: a sign, never proof.

**When it makes nothing.** When a child has more than twelve outfits she has neither won nor bought, or when the last run's outfits are not installed yet. More choice than she can reach is not a reward.

**What it may change.** Data only: one row in `COMPANION_LOOKS` (`web/src/lib/companionLooks.ts`), one `LEDGER_ITEMS` row, and the frozen price table in `src/engine/itemLedger.test.ts`. It may correct the colours or sizes of an outfit that looks wrong. Companions with the fewest outfits come first.

**Fixed by rule, not by the AI.** Price: 600 with wings, or with a cape and a crown; otherwise 500. Rarity epic, slot body, `wonFirst: true`.

**What it may not.** Remove or reprice anything, change chest odds, code, prompts, records or `main`, or install on the kiosk without the owner's yes. It reports an idea for those instead.

**Review of the economy:** 2027-01-31. It worked if chests brought outfits about once a week, at least one was won and then bought, and the cheaper clothes still sell.
