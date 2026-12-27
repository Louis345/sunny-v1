import { expect, it } from "vitest";

// 2026-11-09 owner (Reina): she won the Asteroid card, but every reward break opened Space Invaders (a fixed
// fallback in the node registry) and the card's Play said "played from your map". The human caught it because
// Reina asked to play Asteroid; logs recorded the card and the launch but nothing joined them; the lab tested the
// break's launch, never what she owns. Facts, not a rule: the break offers the games she owns; with none, all of them.
it("offers the games she owns at a reward break, and every arcade game when she owns none", async () => {
  const { rewardBreakGameChoices } = await import("../shared/rewardBreakGames");
  expect(rewardBreakGameChoices(["outfit:cat-ears", "game:asteroid"]).map(row => row.gameId)).toEqual(["asteroid"]);
  expect(rewardBreakGameChoices(["game:asteroid"])[0]).toMatchObject({ name: "Asteroid", file: "asteroid.html" });
  expect(rewardBreakGameChoices([]).map(row => row.gameId).sort()).toEqual(["asteroid", "space-frogger", "space-invaders"]);
  expect(rewardBreakGameChoices(undefined).length).toBe(3);
});

// CHESS-01 (owner, 2026-12-12): chess is the bonus-round prize. Only finishing a bonus-tutor lesson unlocks it, so the
// "owns no games, offer them all" fallback must never hand it out; once she owns it, it is offered, full screen.
it("offers chess only once she owns it, as a full-screen game", async () => {
  const { rewardBreakGameChoices } = await import("../shared/rewardBreakGames");
  expect(rewardBreakGameChoices([]).map(row => row.gameId)).not.toContain("chess");
  expect(rewardBreakGameChoices(["game:asteroid"]).map(row => row.gameId)).not.toContain("chess");
  expect(rewardBreakGameChoices(["game:chess"])).toEqual([{ gameId: "chess", name: "Chess", icon: "♟️", file: "chess.html", fullScreen: true }]);
});

it("finds the game a companion opens by its id, and nothing for an id that is no game", async () => {
  const { ownedCallGame } = await import("../shared/rewardBreakGames");
  expect(ownedCallGame("game:chess")).toMatchObject({ gameId: "chess", fullScreen: true });
  expect(ownedCallGame("game:nope")).toBeNull();
  expect(ownedCallGame("tic_tac_toe")).toBeNull();
});

// 2026-12-27 owner: a child kept asking for an arcade game he had not seen in weeks. It dropped only from the rarest
// chest (1 in 100), and everything the usual chests can give was already won, so they gave no item at all. The logs had
// each empty chest; nothing asked whether anything was left to win. A small game is an everyday drop.
it("lets every chest drop any arcade game she has not won", async () => {
  const { REWARD_CATALOG, eligibleDrops } = await import("../shared/rewardCatalog");
  const games = REWARD_CATALOG.filter(row => row.kind === "game" && !row.prize).map(row => row.id);
  expect(games.length).toBeGreaterThan(2);
  const allButOne = REWARD_CATALOG.map(row => row.id).filter(id => id !== games[0]);
  expect(eligibleDrops("common", [], "2026-10-01T12:00:00.000Z").map(row => row.id)).toEqual(expect.arrayContaining(games));
  expect(eligibleDrops("common", allButOne, "2026-10-01T12:00:00.000Z").map(row => row.id)).toEqual([games[0]]);
});
