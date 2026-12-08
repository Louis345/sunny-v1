# Reward goals: see it, earn the unlock, save up (owner, 2026-12-02)

## Why
Owner: "Why does the World of Warcraft model work? I know what I'm playing for. I want that shiny sword. I need to kill boars." Today coins feel worthless to the child with the most of them (1,551 coins on 12/2; the dearest item costs 150), and rewards arrive as surprises she couldn't aim for. The goal: she always sees what she's working toward, earns the right to buy it through her own work, and then has to save for it.

## What exists (keep it)
- The collection and the closet already show everything she can earn: owned in colour, the rest greyed out (owner 11/07; `RewardCollection.tsx`). Since wardrobe PR 2 (2026-12-07) the closet holds only what she owns and the store shows the rest with how to get it (`web/src/components/closet/`). The Christmas set shows as grey shapes until won.
- Coins from finished stops (about 70 a day for one child, 45 for the other, 11/27–12/2), stop chests, and the once-a-day surprise room when every goal arch is full (`openSurpriseRoom`).

## The model
1. **Visible goals.** Every big item is in the closet from the start as a dark shape with its name: kimono, suit, and so on. She knows it exists.
2. **Teasers.** A few slots are mystery shapes for items not designed yet ("coming soon"), so there is always something new to look forward to. A teaser becomes a real item when it's built and approved.
3. **Earn the unlock through her own work.** An item unlocks only from a learning milestone, never from playing alone: the first time she fills every goal arch in a day (the surprise room), a number of her own right answers, or a finished week. The unlock is the surprise moment: the shape lights up in colour with a reveal.
4. **Then save up.** Unlocked is not owned. Big items cost far more than today's (kimono: 1,500 coins each), so coins have a purpose and a big buy takes weeks. One child may afford it sooner; that's fine, and the twins are never compared.
5. **Her companion wants it with her.** When she looks at an item, the companion is told what it is, whether it's locked, unlocked or owned, what unlocks it and how many coins she has. The companion's persona decides what to say ("ooh, that kimono would be so special"), never a scripted line. Companions never pressure, shame or compare.
6. **Progress she can see.** A locked item shows how close she is (for example, two more full-goal days); an unlocked one shows coins saved against its price.

## First use: the kimonos
- Sakura Kimono and Wave Kimono (code-built, branch `wardrobe/kimono-set`, fit all 8 dressable companions), after Saori's try-on.
- Visible in the store with a lock and their price (wardrobe PR 2). Unlock: her first day with every goal arch full (the surprise room reveals and unlocks one). Price: 1,500 coins each.

## Later on the same model
- Swapping companions: a new companion shown as a dark shape, unlocked by a milestone, then bought.
- Teasers for the next season's items.

## Measured
- Does she work toward a visible goal? Sessions and own-work reps in the days after an unlock vs before.
- Are coins worth something? Coins held vs spent; time from unlock to purchase.
- No harm: drop-offs after a missed goal; nothing in the model may reward play without learning.

## Not now
Built after #59 merges, test-first, on its own branch. Nothing reaches the girls before Saori approves the items.
