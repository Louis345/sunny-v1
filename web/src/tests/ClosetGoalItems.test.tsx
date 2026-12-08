import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ClosetStore } from "../components/closet/ClosetStore";
import { RewardCollection } from "../components/RewardCollection";
import { resolvePreparedWardrobePresentation } from "../lib/wardrobeBodyProfiles";

// Reward goals (owner, 2026-12-02): the kimonos are locked goal items until the surprise room unlocks one; an unlocked
// one shows its price and buys with her saved coins (the server has the last word). Rewritten 2026-12-07 for the new
// store (wardrobe PR 2): the kimonos sit in the store with a lock and their price.
const elli = { id: "elli", name: "Elli", modelUrl: resolvePreparedWardrobePresentation("elli")!.bodyModelUrl };

function store(wallet: { coins: number; unlockedRewardIds: string[] }) {
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
    const json = (data: unknown) => ({ ok: true, json: async () => data });
    if (url === "/api/rewards/wallet/lab-child") return json({ coins: wallet.coins, ownedRewardIds: [], unlockedRewardIds: wallet.unlockedRewardIds });
    if (url === "/api/rewards/purchase") { posts.push(JSON.parse(init?.body ?? "{}")); return json({ ok: true, balance: wallet.coins - 1500 }); }
    return json({ ok: true });
  }));
  render(<ClosetStore companion={elli} companionPreview={<div />} wallet={{ childId: "lab-child" }} onWardrobeChange={vi.fn()} onExit={vi.fn()} />);
  return posts;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

it("before the unlock: both kimonos are locked in the store and a tap buys nothing", async () => {
  const posts = store({ coins: 2000, unlockedRewardIds: [] });
  await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("2000"));
  fireEvent.click(screen.getByTestId("store"));
  for (const name of ["Sakura Kimono", "Wave Kimono"]) expect(screen.getByRole("button", { name }).getAttribute("data-how")).toBe("locked");
  fireEvent.click(screen.getByRole("button", { name: "Sakura Kimono" }));
  fireEvent.click(screen.getByTestId("buy"));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(posts).toEqual([]);
});

it("after the unlock: Sakura buys at 1500, Wave stays locked", async () => {
  const posts = store({ coins: 2000, unlockedRewardIds: ["outfit:sakura-kimono"] });
  await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("2000"));
  fireEvent.click(screen.getByTestId("store"));
  expect(screen.getByRole("button", { name: "Wave Kimono" }).getAttribute("data-how")).toBe("locked");
  fireEvent.click(screen.getByRole("button", { name: "Sakura Kimono" }));
  fireEvent.click(screen.getByTestId("buy"));
  await waitFor(() => expect(posts).toEqual([expect.objectContaining({ childId: "lab-child", offer: { kind: "outfit", itemId: "outfit:sakura-kimono" } })]));
});

it("her collection names a goal item's way in (the goal arches, then its price), not a chest", () => {
  render(<RewardCollection ownedIds={[]} />);
  const tile = screen.getByTestId("reward-tile-outfit:sakura-kimono");
  expect(tile.textContent).toContain("Fill every goal arch · 1500 🪙");
  expect(tile.textContent).not.toContain("Not in chests yet");
});
