import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WardrobeStoreLab, companionsWhoCanWear } from "../components/WardrobeStoreLab";
import { resolvePreparedWardrobePresentation } from "../lib/wardrobeBodyProfiles";
import { REWARD_CATALOG } from "../../../src/shared/rewardCatalog";

// Owner-reported 2026-11-28: Ila won items on Elli, picked Yukari, opened the closet, and her items were gone.
// Ownership is per child, but the try-on row hid every owned item Yukari's body cannot wear, so she thought they were lost.
// Why the human caught it: she remembered winning them and saw an empty row.
// Why the logs did not: nothing was logged for a hidden item; the wallet load still said owned=N.
// Why the lab missed it: closet tests used Elli (or mocked every approval), and the tray test asserted the hiding.
// Rule: owned things always show; one that does not fit is dimmed, cannot be worn, and shows who it does fit.
// This file uses the real fit gate (no approval mocks), so "fits" is exactly what the renderer will draw.
const call = { talkPhase: "idle" as const, responseText: "", error: null, onAskVoice: vi.fn() };
const yukari = { id: "yukari", name: "Yukari", modelUrl: resolvePreparedWardrobePresentation("yukari")?.bodyModelUrl ?? "/companions/3852603318431396015.vrm" };
const catEars = REWARD_CATALOG.find((row) => row.id === "outfit:cat-ears")!;

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const json = (data: unknown) => ({ ok: true, json: async () => data });
    if (url === "/api/rewards/wallet/ila") return json({ coins: 0, ownedRewardIds: ["outfit:cat-ears", "outfit:sky-ribbon-dress"] });
    return json({ ok: true });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("names the other companions whose bodies can wear an item, never the current one", () => {
  const who = companionsWhoCanWear(catEars, "yukari").map((row) => row.id);
  expect(who).toContain("elli");
  expect(who).not.toContain("yukari");
});

it("on Yukari, owned cat ears show dimmed with Elli's tag, a tap does not wear them, and a dress that fits still does", async () => {
  const onWardrobeChange = vi.fn();
  render(<WardrobeStoreLab companion={yukari} companionPreview={<div />} call={call} onWardrobeChange={onWardrobeChange} onExit={vi.fn()} visitSeed="closet-no-fit" wallet={{ childId: "ila" }} />);
  await waitFor(() => expect(screen.getByTestId("reward-tile-outfit:cat-ears")).toHaveAttribute("data-locked", "false"));
  expect(within(screen.getByTestId("reward-tile-outfit:cat-ears")).getByTestId("fits-on-elli")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yukari’s closet" }));
  const ears = screen.getByTestId("try-on-outfit:cat-ears");
  expect(ears).toHaveAttribute("aria-disabled", "true");
  expect(ears).toHaveAttribute("data-fits", "false");
  expect(within(ears).getByTestId("fits-on-elli")).toBeTruthy();
  expect(within(ears).queryByTestId("fits-on-yukari")).toBeNull();
  onWardrobeChange.mockClear();
  fireEvent.click(ears);
  expect(screen.getByTestId("try-on-outfit:cat-ears")).toHaveAttribute("data-worn", "false");
  expect(onWardrobeChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("try-on-outfit:sky-ribbon-dress"));
  await waitFor(() => expect(screen.getByTestId("try-on-outfit:sky-ribbon-dress")).toHaveAttribute("data-worn", "true"));
});
