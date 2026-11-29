import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TryOnTray, type TryOnEntry } from "../components/TryOnTray";
import { REWARD_CATALOG } from "../../../src/shared/rewardCatalog";

// Owner 2026-11-15 (mock approved): one row, every circle she can tap does something, locked things show their chest.
const item = (id: string) => REWARD_CATALOG.find(row => row.id === id)!;
const entries: TryOnEntry[] = [
  { item: item("outfit:sky-ribbon-dress"), owned: true, fits: true, tint: "#7cc8ff", worn: true },
  { item: item("outfit:cat-ears"), owned: true, fits: false, fitsOn: [{ id: "elli", name: "Elli" }], worn: false },
  { item: item("outfit:rose-ribbon-dress"), owned: false, fits: true, chest: "legendary", worn: false },
  { item: item("game:asteroid"), owned: true, fits: true, worn: false },
];

it("shows one circle per wearable thing in its real colour, and hides what is not clothing", () => {
  render(<TryOnTray entries={entries} onWear={() => {}} onOriginal={() => {}} onClose={() => {}} companionName="Princess" />);
  const sky = screen.getByTestId("try-on-outfit:sky-ribbon-dress");
  expect(sky.style.backgroundColor).toBe("rgb(124, 200, 255)");
  expect(sky.getAttribute("data-worn")).toBe("true");
  expect(screen.queryByTestId("try-on-game:asteroid")).toBeNull();
  expect(screen.getByTestId("try-on-outfit:rose-ribbon-dress").getAttribute("data-chest")).toBe("legendary");
});

it("wears on one tap, and every circle does something", () => {
  const onWear = vi.fn(), onLocked = vi.fn(), onOriginal = vi.fn(), onClose = vi.fn();
  render(<TryOnTray entries={entries} onWear={onWear} onLocked={onLocked} onOriginal={onOriginal} onClose={onClose} companionName="Princess" />);
  fireEvent.click(screen.getByTestId("try-on-outfit:sky-ribbon-dress"));
  expect(onWear).toHaveBeenCalledWith(item("outfit:sky-ribbon-dress"));
  fireEvent.click(screen.getByTestId("try-on-outfit:rose-ribbon-dress"));
  expect(onLocked).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Her own clothes" }));
  expect(onOriginal).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

// Owner-reported 2026-11-28 (Ila on Yukari): her owned items vanished when this companion could not wear them, and she
// thought they were gone. An owned item always shows; one that does not fit is dimmed, cannot be worn, and carries a
// tiny tag of who it fits.
it("shows an owned item that does not fit as dimmed with who it fits, and a tap does not wear it", () => {
  const onWear = vi.fn(), onNoFit = vi.fn();
  render(<TryOnTray entries={entries} onWear={onWear} onNoFit={onNoFit} onOriginal={() => {}} onClose={() => {}} companionName="Yukari" />);
  const ears = screen.getByTestId("try-on-outfit:cat-ears");
  expect(ears.getAttribute("aria-disabled")).toBe("true");
  expect(ears.getAttribute("data-fits")).toBe("false");
  expect(within(ears).getByTestId("fits-on-elli").getAttribute("aria-label")).toBe("Fits Elli");
  fireEvent.click(ears);
  expect(onWear).not.toHaveBeenCalled();
  expect(onNoFit).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByTestId("try-on-outfit:sky-ribbon-dress"));
  expect(onWear).toHaveBeenCalledWith(item("outfit:sky-ribbon-dress"));
});

// Ila 2026-11-28: her Santa set vanished when she picked Yukari. A Christmas item she owns that this companion cannot
// wear shows in the Christmas row, dimmed, with who can wear it, and a tap never wears it.
it("keeps her owned Christmas items in the Christmas row on a companion who cannot wear them", () => {
  const santa = REWARD_CATALOG.find(row => row.id === "outfit:santa-hat")!;
  const onWear = vi.fn(), onNoFit = vi.fn();
  render(<TryOnTray entries={[{ item: santa, owned: true, fits: false, fitsOn: [{ id: "elli", name: "Elli" }], worn: false }]} onWear={onWear} onNoFit={onNoFit} onOriginal={() => {}} onClose={() => {}} companionName="Yukari" />);
  const tile = within(screen.getByTestId("try-on-season-row")).getByTestId("try-on-outfit:santa-hat");
  expect(tile.getAttribute("data-fits")).toBe("false");
  fireEvent.click(tile);
  expect(onWear).not.toHaveBeenCalled();
  expect(onNoFit).toHaveBeenCalledTimes(1);
});
