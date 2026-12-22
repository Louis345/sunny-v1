import { REWARD_CATALOG } from "./itemLedger";

export type RewardBreakGame = { gameId: string; name: string; icon: string; file: string; fullScreen?: boolean };

/**
 * The games a reward break offers her (owner, 2026-11-09): the 8-bit game cards she owns, as facts from her wallet;
 * with none yet, every arcade game except a prize (CHESS-01: chess is unlocked only by the bonus round).
 * The catalog is the one list; nothing here picks for her.
 */
export function rewardBreakGameChoices(ownedRewardIds: readonly string[] | undefined): RewardBreakGame[] {
  const games = REWARD_CATALOG.filter(item => item.kind === "game" && item.gameId)
    .map(item => ({ gameId: item.gameId!, name: item.name, icon: item.icon, file: `${item.gameId}.html`, rewardId: item.id, prize: Boolean(item.prize), ...(item.fullScreen ? { fullScreen: true } : {}) }));
  const owned = new Set(ownedRewardIds ?? []);
  const mine = games.filter(game => owned.has(game.rewardId));
  return (mine.length ? mine : games.filter(game => !game.prize)).map(({ rewardId: _rewardId, prize: _prize, ...game }) => game);
}

/** The reward game behind an id like "game:chess", for a companion who opens it when she asks; null for anything else. */
export function ownedCallGame(rewardId: string): RewardBreakGame | null {
  return rewardId.startsWith("game:") ? rewardBreakGameChoices([rewardId]).find((game) => `game:${game.gameId}` === rewardId) ?? null : null;
}
