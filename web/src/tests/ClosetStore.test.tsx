// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prepared from "../lib/wardrobePrepared.generated.json";
import { ClosetStore, type ClosetEvent, type ClosetFacts } from "../components/closet/ClosetStore";
import { WARDROBE_LOOK_CHANGED_EVENT } from "../lib/boardPortraitLook";
import { COINS_CHANGED_EVENT } from "../components/CallClock";

/**
 * Wardrobe PR 2 (2026-12-07): the closet and store on her real coins. Carries over the old store's invariants
 * (server wallet, real purchase, one charge per double tap, try-on is not wearing, chart wearing, the look-changed
 * event the board portrait redraws on, testing mode) onto the sandbox design the family approved.
 */
const ELLI_BODY = (prepared as Array<{ companionId: string; modelUrl: string }>).find(body => body.companionId === "elli")!.modelUrl;
const CHILD = "closet-test-child";
type Call = { url: string; body: Record<string, unknown> | null };

function serve(wallet: { coins: number; ownedRewardIds: string[]; unlockedRewardIds?: string[] }, purchase?: (body: Record<string, unknown>) => unknown) {
  const calls: Call[] = [];
  let coins = wallet.coins;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    calls.push({ url, body });
    if (url.startsWith("/api/rewards/wallet/")) return new Response(JSON.stringify({ ...wallet, coins, wearing: {} }));
    if (url === "/api/rewards/purchase") {
      const result = purchase ? purchase(body!) : (() => { coins -= 130; return { ok: true, balance: coins }; })();
      return new Response(JSON.stringify(result));
    }
    if (url.startsWith("/api/rewards/wearing/")) return new Response(JSON.stringify({ ok: true }));
    return new Response("{}", { status: 404 });
  }));
  return calls;
}

function mount(options: { testing?: boolean; wallet?: boolean } = {}) {
  const facts: ClosetFacts[] = [];
  const events: ClosetEvent[] = [];
  const looks: unknown[] = [];
  const onExit = vi.fn();
  const view = render(
    <ClosetStore
      companion={{ id: "elli", name: "Elli", modelUrl: ELLI_BODY }}
      companionPreview={<div data-testid="her-body" />}
      wallet={options.wallet === false ? undefined : { childId: CHILD }}
      testingCloset={options.testing}
      talk={{ phase: "idle", onAskVoice: vi.fn() }}
      onWardrobeChange={(look) => looks.push(look)}
      onClosetFacts={(row) => facts.push(row)}
      onClosetEvent={(row) => events.push(row)}
      onExit={onExit}
    />,
  );
  return { ...view, facts, events, looks, onExit };
}

beforeEach(() => { localStorage.clear(); vi.useRealTimers(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const openStore = () => fireEvent.click(screen.getByTestId("store"));
const purchases = (calls: Call[]) => calls.filter(call => call.url === "/api/rewards/purchase");

describe("closet and store on her real coins", () => {
  it("shows her server coins and only what she owns in the closet", async () => {
    serve({ coins: 240, ownedRewardIds: ["outfit:plum-ribbon-dress"] });
    mount();
    await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("240"));
    expect(screen.getByRole("button", { name: "Plum Ribbon Dress" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Teal Ribbon Dress" })).toBeNull();
  });

  it("buys through the purchase route, tells the call clock, wears it and saves it to her chart", async () => {
    const calls = serve({ coins: 240, ownedRewardIds: [] });
    const coinsSeen: unknown[] = [];
    window.addEventListener(COINS_CHANGED_EVENT, (event) => coinsSeen.push((event as CustomEvent).detail));
    mount();
    await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("240"));
    openStore();
    fireEvent.click(screen.getByRole("button", { name: "Teal Ribbon Dress" }));
    fireEvent.click(screen.getByTestId("buy"));
    fireEvent.click(screen.getByTestId("buy"));
    await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("110"));
    expect(purchases(calls)).toHaveLength(1);
    expect(purchases(calls)[0].body).toEqual({ childId: CHILD, receiptId: `wardrobe:${CHILD}:teal-ribbon-dress`, offer: { kind: "outfit", itemId: "outfit:teal-ribbon-dress" } });
    expect(coinsSeen).toContainEqual({ childId: CHILD, coins: 110 });
    await waitFor(() => expect(calls.some(call => call.url === `/api/rewards/wearing/${CHILD}` && call.body?.outfitItemId === "teal-ribbon-dress")).toBe(true));
  });

  it("never calls the purchase route when she is short, for a locked goal item, or for a chest-only item", async () => {
    const calls = serve({ coins: 20, ownedRewardIds: [] });
    mount();
    await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("20"));
    openStore();
    for (const name of ["Teal Ribbon Dress", "Sakura Kimono"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      fireEvent.click(screen.getByTestId("buy"));
    }
    fireEvent.click(screen.getByRole("button", { name: "head" }));
    fireEvent.click(screen.getByRole("button", { name: "Santa Hat" }));
    fireEvent.click(screen.getByTestId("buy"));
    expect(purchases(calls)).toHaveLength(0);
    expect(screen.getByTestId("coins").textContent).toBe("20");
  });

  it("a try-on is not wearing: nothing is saved to her chart for an item she has not bought", async () => {
    const calls = serve({ coins: 240, ownedRewardIds: [] });
    mount();
    await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("240"));
    openStore();
    fireEvent.click(screen.getByRole("button", { name: "Teal Ribbon Dress" }));
    expect(calls.some(call => call.url.startsWith("/api/rewards/wearing/"))).toBe(false);
  });

  it("sells the ribbon dresses released on 2026-12-27, once her coins reach their price", async () => {
    serve({ coins: 240, ownedRewardIds: [] });
    mount();
    await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("240"));
    openStore();
    expect(screen.getByRole("button", { name: "Mint Ribbon Dress" })).toBeTruthy();
  });

  it("wearing an owned item redraws the board portrait (BUGS.md 2026-11-13 invariant)", async () => {
    serve({ coins: 0, ownedRewardIds: ["outfit:plum-ribbon-dress"] });
    const changed = vi.fn();
    window.addEventListener(WARDROBE_LOOK_CHANGED_EVENT, changed);
    mount();
    // A loaded machine (the full suite) can take seconds to land the wallet; wait for it, then the tap is synchronous.
    await screen.findByRole("button", { name: "Plum Ribbon Dress" }, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "Plum Ribbon Dress" }));
    expect(changed).toHaveBeenCalled();
    window.removeEventListener(WARDROBE_LOOK_CHANGED_EVENT, changed);
  });

  it("testing mode lends every item, wears anything, and touches no wallet", async () => {
    const calls = serve({ coins: 0, ownedRewardIds: [] });
    const { looks } = mount({ testing: true, wallet: false });
    fireEvent.click(screen.getByRole("button", { name: "Mint Ribbon Dress" }));
    expect(looks.at(-1)).toMatchObject({ outfitId: "sleeveless-dress", outfitMaterialVariant: { id: "mint-ribbon-dress" } });
    expect(calls).toHaveLength(0);
  });

  it("tells her facts only (no mood, no verdict) and sends a try-on as a store event", async () => {
    serve({ coins: 240, ownedRewardIds: [] });
    const { facts, events } = mount();
    await waitFor(() => expect(facts.at(-1)?.coins).toBe(240));
    openStore();
    fireEvent.click(screen.getByRole("button", { name: "Teal Ribbon Dress" }));
    await waitFor(() => expect(events.some(event => event.shoppingEvent?.itemId === "teal-ribbon-dress")).toBe(true), { timeout: 2000 });
    const last = facts.at(-1)!;
    expect(last).toMatchObject({ screen: "store", coins: 240, tryingOn: ["Teal Ribbon Dress"] });
    expect(last.items.find(item => item.name === "Sakura Kimono")).toMatchObject({ price: 1500, owned: false, locked: true });
    expect(JSON.stringify(last)).not.toMatch(/mood|verdict|opinion/i);
  });

  it("has no words on the kid screen: only numbers", async () => {
    serve({ coins: 240, ownedRewardIds: ["outfit:plum-ribbon-dress"] });
    mount();
    await waitFor(() => expect(screen.getByTestId("coins").textContent).toBe("240"));
    openStore();
    const closet = screen.getByTestId("closet-store");
    expect(closet.parentElement).toBe(document.body);
    expect(closet.textContent ?? "").not.toMatch(/\p{L}/u); // pictures and numbers only
    expect(closet.textContent).toContain("240");
  });

  // Carried over from the old collection (2026-11-15 and 2026-11-28, human-caught): Wear on an item that did not fit
  // did nothing, and every dress looked the same. Why the human caught it: a tap did nothing on screen. Rule: an owned
  // item made for another body is dimmed with the faces of who can wear it, and a dress is drawn in its real colour.
  it("dims an owned item that does not fit this companion and shows who can wear it", async () => {
    serve({ coins: 0, ownedRewardIds: ["outfit:sky-ribbon-dress"] });
    render(
      <ClosetStore companion={{ id: "no-body-companion", name: "Nobody", modelUrl: "/companions/none.vrm" }} companionPreview={<div />}
        wallet={{ childId: CHILD }} onWardrobeChange={vi.fn()} onExit={vi.fn()} />,
    );
    const dress = await screen.findByRole("button", { name: "Sky Ribbon Dress" });
    expect(dress.className).toContain("is-dim");
    expect(dress.querySelector('[data-testid="fits-on-elli"]')).toBeTruthy();
    expect(dress.querySelector("path")?.getAttribute("fill")).toBe("#7cc8ff");
  });

  it("the back arrow leaves the store first, then the closet", async () => {
    serve({ coins: 0, ownedRewardIds: [] });
    const { onExit } = mount();
    openStore();
    act(() => { fireEvent.click(screen.getByRole("button", { name: "back" })); });
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
