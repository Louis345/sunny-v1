import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RewardCollection } from "../components/RewardCollection";
import { CHRISTMAS_2026, REWARD_CATALOG } from "../../../src/shared/rewardCatalog";

// Christmas drop 2026, S5 (owner, 2026-11-25): the Christmas set shows as greyed-out shapes, filling in as she wins
// them, with no text she needs to read (F4).

const christmas = REWARD_CATALOG.filter(item => item.season === CHRISTMAS_2026.id);
const IN = "2026-12-10T17:00:00.000Z";

describe("the Christmas set in her collection", () => {
  it("has its own row with every item, greyed until won", () => {
    render(<RewardCollection ownedIds={[christmas[0]!.id]} nowIso={IN} />);
    const row = screen.getByTestId("reward-section-christmas");
    for (const item of christmas) expect(within(row).getByTestId(`reward-tile-${item.id}`).getAttribute("data-locked")).toBe(item === christmas[0] ? "false" : "true");
  });
});

// Rewritten 2026-12-07 for the new closet (wardrobe PR 2): a won piece is in her closet to wear; the rest are in the
// store as pictures of themselves marked chest-only (never sold), with no text she needs to read.
describe("the Christmas set in the closet and store", () => {
  it("a won piece is wearable in her closet; the rest are chest-only pictures in the store, no words", async () => {
    const { ClosetStore } = await import("../components/closet/ClosetStore");
    const { resolvePreparedWardrobePresentation } = await import("../lib/wardrobeBodyProfiles");
    const { fireEvent, waitFor, cleanup } = await import("@testing-library/react");
    const hats = christmas.filter(item => item.slot === "head");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => (url.includes("/wallet/") ? { coins: 0, ownedRewardIds: [hats[0]!.id] } : { ok: true }) })));
    const elli = { id: "elli", name: "Elli", modelUrl: resolvePreparedWardrobePresentation("elli")!.bodyModelUrl };
    render(<ClosetStore companion={elli} companionPreview={<div />} wallet={{ childId: "season-child" }} onWardrobeChange={vi.fn()} onExit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "head" }));
    await waitFor(() => expect(screen.getByRole("button", { name: hats[0]!.name })).toBeTruthy());
    fireEvent.click(screen.getByTestId("store"));
    const other = screen.getByRole("button", { name: hats[1]!.name });
    expect(other.getAttribute("data-how")).toBe("chest_only");
    expect(other.textContent).toContain(hats[1]!.icon);
    expect(other.textContent).not.toMatch(/[a-z]{3,}/i);
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });
});

// S4: a legendary reveal looks and sounds different from a common one; a Christmas item opens with snow.
describe("the tier reveal", () => {
  it("a legendary item bursts in gold with the legendary sound; a common one does neither", async () => {
    vi.useFakeTimers();
    const sfx = await import("../utils/gameSfx");
    const play = vi.spyOn(sfx, "playLootSfx").mockImplementation(() => true);
    const { NodeTreasureChest, CHEST_OPEN_MS, chestFromServer } = await import("../components/NodeTreasureChest");
    const { act, fireEvent, cleanup } = await import("@testing-library/react");
    const tiara = christmas.find(item => item.rarity === "legendary")!;
    const legendary = chestFromServer({ kind: "legendary", rarity: "legendary", coins: 60, bonusChance: 1, bonus: { kind: "item", itemId: tiara.id } });
    const view = render(<NodeTreasureChest {...legendary} onCollect={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /tap to open/i }));
    act(() => { vi.advanceTimersByTime(CHEST_OPEN_MS); });
    expect(view.container.querySelector(".node-chest__burst")).toBeTruthy();
    expect(view.container.querySelector(".node-chest__snow")).toBeTruthy();
    expect(play).toHaveBeenLastCalledWith("legendary");
    cleanup();
    const hat = christmas.find(item => item.rarity === "common")!;
    const common = chestFromServer({ kind: "common", rarity: "common", coins: 8, bonusChance: 0.45, bonus: { kind: "item", itemId: hat.id } });
    const plain = render(<NodeTreasureChest {...common} onCollect={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /tap to open/i }));
    act(() => { vi.advanceTimersByTime(CHEST_OPEN_MS); });
    expect(plain.container.querySelector(".node-chest__burst")).toBeNull();
    expect(plain.container.querySelector(".node-chest__snow")).toBeTruthy();
    expect(play).toHaveBeenLastCalledWith("common");
    vi.useRealTimers();
  });
});
