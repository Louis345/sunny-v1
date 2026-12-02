import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WardrobeStoreLab, type WardrobeShoppingContext } from "../components/WardrobeStoreLab";
import { RewardCollection } from "../components/RewardCollection";
import { resolvePreparedWardrobePresentation } from "../lib/wardrobeBodyProfiles";

// Reward goals (owner, 2026-12-02): in her closet the kimonos are dark named shapes until the surprise room unlocks one;
// an unlocked one is in colour with its price and a tap buys it with her saved coins (the server has the last word).
const call = { talkPhase: "idle" as const, responseText: "", error: null, onAskVoice: vi.fn() };
const elli = { id: "elli", name: "Elli", modelUrl: resolvePreparedWardrobePresentation("elli")!.bodyModelUrl };

function closet(wallet: { coins: number; unlockedRewardIds: string[] }, onShoppingContextChange?: (context: WardrobeShoppingContext) => void) {
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
    const json = (data: unknown) => ({ ok: true, json: async () => data });
    if (url === "/api/rewards/wallet/lab-child") return json({ coins: wallet.coins, ownedRewardIds: [], unlockedRewardIds: wallet.unlockedRewardIds });
    if (url === "/api/rewards/purchase") { posts.push(JSON.parse(init?.body ?? "{}")); return json({ ok: true, balance: wallet.coins - 1500 }); }
    return json({ ok: true });
  }));
  render(<WardrobeStoreLab companion={elli} companionPreview={<div />} call={call} onWardrobeChange={vi.fn()} onExit={vi.fn()} visitSeed="closet-goals" wallet={{ childId: "lab-child" }} onShoppingContextChange={onShoppingContextChange} />);
  return posts;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

it("before the unlock: both kimonos are dark named shapes and a tap buys nothing", async () => {
  const posts = closet({ coins: 2000, unlockedRewardIds: [] });
  await waitFor(() => expect(screen.getByRole("button", { name: "Elli’s closet" })).toBeTruthy());
  await new Promise(resolve => setTimeout(resolve, 50));
  fireEvent.click(screen.getByRole("button", { name: "Elli’s closet" }));
  const row = await screen.findByTestId("try-on-goal-row");
  for (const id of ["outfit:sakura-kimono", "outfit:wave-kimono"]) expect(within(row).getByTestId(`try-on-${id}`)).toHaveAttribute("data-goal", "locked");
  fireEvent.click(within(row).getByTestId("try-on-outfit:sakura-kimono"));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(posts).toEqual([]);
});

it("after the unlock: Sakura is in colour with its price, a tap buys it, Wave stays dark", async () => {
  const posts = closet({ coins: 2000, unlockedRewardIds: ["outfit:sakura-kimono"] });
  fireEvent.click(await screen.findByRole("button", { name: "Elli’s closet" }));
  const row = await screen.findByTestId("try-on-goal-row");
  await waitFor(() => expect(within(row).getByTestId("try-on-outfit:sakura-kimono")).toHaveAttribute("data-goal", "unlocked"));
  expect(within(row).getByTestId("try-on-outfit:wave-kimono")).toHaveAttribute("data-goal", "locked");
  fireEvent.click(within(row).getByTestId("try-on-outfit:sakura-kimono"));
  await waitFor(() => expect(posts).toEqual([expect.objectContaining({ childId: "lab-child", offer: { kind: "outfit", itemId: "outfit:sakura-kimono" } })]));
  // Bought: it leaves the goal row and is hers to wear.
  await waitFor(() => expect(screen.getByTestId("try-on-outfit:sakura-kimono")).not.toHaveAttribute("data-goal"));
});

it("a tap on a goal item gives her companion its facts: name, state, price and her coins", async () => {
  const contexts: WardrobeShoppingContext[] = [];
  closet({ coins: 320, unlockedRewardIds: [] }, (context) => contexts.push(context));
  fireEvent.click(await screen.findByRole("button", { name: "Elli’s closet" }));
  fireEvent.click(within(await screen.findByTestId("try-on-goal-row")).getByTestId("try-on-outfit:wave-kimono"));
  await waitFor(() => expect(contexts.at(-1)?.goalItem).toEqual({ itemId: "outfit:wave-kimono", name: "Wave Kimono", state: "locked", price: 1500, coins: 320 }));
});

it("her collection names a goal item's way in (the goal arches, then its price), not a chest", () => {
  render(<RewardCollection ownedIds={[]} />);
  const tile = screen.getByTestId("reward-tile-outfit:sakura-kimono");
  expect(tile.textContent).toContain("Fill every goal arch · 1500 🪙");
  expect(tile.textContent).not.toContain("Not in chests yet");
});
