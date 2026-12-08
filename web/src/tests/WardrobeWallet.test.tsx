import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClosetStore } from "../components/closet/ClosetStore";
import { createInitialWardrobeStoreState } from "../lib/wardrobeStore";
import { resolvePreparedWardrobePresentation } from "../lib/wardrobeBodyProfiles";
import { withServerWallet } from "../lib/wardrobeWallet";

// Owner, 2026-11-07: the closet in the earned call spends her real coins (the one balance the chests fill), shows what
// she really owns, and never runs on browser-only demo coins. Rewritten 2026-12-07 for the new closet and store
// (wardrobe PR 2); ClosetStore.test.tsx holds the purchase, double-tap, short-coins and call-clock invariants.
const companion = { id: "elli", name: "Elli", modelUrl: resolvePreparedWardrobePresentation("elli")!.bodyModelUrl };
type Server = { purchases: unknown[]; signals: Array<Record<string, unknown>> };
function fakeServer(start: { coins: number; owned?: string[] }): Server {
  const server: Server = { purchases: [], signals: [] };
  let coins = start.coins;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const json = (data: unknown) => ({ ok: true, json: async () => data });
    if (url === "/api/rewards/wallet/wallet-child") return json({ coins, ownedRewardIds: start.owned ?? [] });
    if (url === "/api/rewards/wearing/wallet-child") return json({ ok: true });
    if (url === "/api/child/wallet-child/wardrobe-signal") { server.signals.push(JSON.parse(String(init?.body))); return json({ ok: true }); }
    if (url === "/api/rewards/purchase") { server.purchases.push(JSON.parse(String(init?.body))); coins -= 130; return json({ ok: true, balance: coins }); }
    throw new Error(`unexpected ${url}`);
  }));
  return server;
}
const closet = () => render(<ClosetStore companion={companion} companionPreview={<div />} wallet={{ childId: "wallet-child" }} onWardrobeChange={vi.fn()} onExit={vi.fn()} />);

beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("replaces browser coins with her saved coins and her saved closet", () => {
  const state = withServerWallet(createInitialWardrobeStoreState(), { coins: 40, ownedRewardIds: ["outfit:star-halo", "game:asteroid"] });
  expect(state.ledger.reduce((sum, row) => sum + row.amount, 0)).toBe(40);
  expect(state.ownedItemIds).toEqual(["star-halo"]);
});

// Owner 2026-11-11: looks never migrate between companions or children, so opening a closet leaves every saved closet
// exactly as it was. The storage key is kept so looks the kiosk saved before the new closet survive.
it("leaves each child's saved looks where they were when the closet loads", async () => {
  fakeServer({ coins: 0 });
  const look = { ...createInitialWardrobeStoreState(), ownedItemIds: ["sleeveless-dress"], equippedByCompanion: { matilda: { outfitItemId: "sleeveless-dress" } } };
  window.localStorage.setItem("sunny:wardrobe-store-lab:v1:wallet-child", JSON.stringify(look));
  window.localStorage.setItem("sunny:wardrobe-store-lab:v1:other-child", JSON.stringify(look));
  closet();
  await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("0"));
  expect(JSON.parse(window.localStorage.getItem("sunny:wardrobe-store-lab:v1:wallet-child")!).equippedByCompanion).toEqual({ matilda: { outfitItemId: "sleeveless-dress" } });
  expect(JSON.parse(window.localStorage.getItem("sunny:wardrobe-store-lab:v1:other-child")!)).toEqual(look);
});

// Owner 2026-11-12, kept 2026-12-07 (epic note 23): what she tries on, buys and wears reaches the server as wardrobe
// signals for the Studio. Never learning evidence, and no verdict field any more.
it("sends each try-on, purchase and wear to the server as a wardrobe signal, without a verdict", async () => {
  const server = fakeServer({ coins: 1000 });
  closet();
  await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("1000"));
  fireEvent.click(screen.getByTestId("store"));
  fireEvent.click(screen.getByRole("button", { name: "Teal Ribbon Dress" }));
  fireEvent.click(screen.getByTestId("buy"));
  await waitFor(() => expect(server.signals.map(signal => signal.action)).toEqual(["previewed", "purchased", "equipped"]));
  expect(server.signals.every(signal => signal.itemId === "teal-ribbon-dress" && signal.companionId === "elli" && !("verdict" in signal))).toBe(true);
});

// Owner 2026-11-12 (the WoW loop): the companion's wish is a goal she can see, with her coins toward it.
it("shows the companion's wish in the store with her coins toward it", async () => {
  fakeServer({ coins: 40 });
  closet();
  await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("40"));
  fireEvent.click(screen.getByTestId("store"));
  expect(screen.getByRole("button", { name: "her wish" }).textContent).toContain("40 / 150");
});
