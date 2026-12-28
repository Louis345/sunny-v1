import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PetFarmView } from "../../../src/shared/petFarmRules";
import { FarmButton, PetFarmOverlay } from "../components/PetFarmOverlay";
import { fetchCreatures } from "../utils/creatureApi";

/** Contract 55: the farm waits for the lit tutor doors. Pictures only. The child is invented. The doors' side is in SpellingTutorDoor.test. */
const farm = { coins: 0, pets: [], shop: [{ id: "dewbun", books: 0, needs: 4 }], dreamId: null, waitingBooks: 2, food: {}, prices: {} } as unknown as PetFarmView;
const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the grey farm", () => {
  it("is dark, shows each lit door instead of a call to come in, and a tap points at the doors", () => {
    const onOpen = vi.fn(), onClosedTap = vi.fn();
    const { rerender } = render(<FarmButton place="map" farm={farm} closedBy={["math", "spelling"]} onOpen={onOpen} onClosedTap={onClosedTap} />);
    const button = screen.getByTestId("farm-button");
    expect(button).toHaveAttribute("data-closed", "true");
    expect([...button.querySelectorAll("[data-emblem]")].map((row) => row.getAttribute("data-emblem"))).toEqual(["math", "spelling"]);
    expect(screen.queryByTestId("farm-button-book")).toBeNull();
    fireEvent.click(button);
    expect(onOpen).not.toHaveBeenCalled(); expect(onClosedTap).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("farm-button-doors")).toHaveAttribute("data-wiggle", "true");
    // Her last door is done: the same button is bright again and opens.
    rerender(<FarmButton place="map" farm={farm} closedBy={[]} onOpen={onOpen} onClosedTap={onClosedTap} />);
    expect(button).toHaveAttribute("data-closed", "false");
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
  it("is grey in the styles, and both places she can open it from are given the same rule", () => {
    expect(readFileSync(resolve(process.cwd(), "src/components/PetFarmOverlay.css"), "utf8")).toMatch(/data-closed=true\][^{]*\{[^}]*(grayscale|saturate)/);
    const buttons = app.match(/<FarmButton [^>]*(?:=>[^>]*)*\/>/g) ?? [];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) expect(button).toContain("closedBy={creatureSnapshot?.farmClosedBy}");
    expect(app.match(/setPetFarmOpen\(true\)/g)).toHaveLength(buttons.length); // no other way in
  });
});

describe("the farm screen", () => {
  it("closes when the server says a tutor door is lit, so she is never left at a page that cannot load", () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
    const onClose = vi.fn();
    render(<PetFarmOverlay childId="lab-child" onClose={onClose} />);
    const source = (screen.getByTitle("Pet farm") as HTMLIFrameElement).contentWindow;
    act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "pet_farm_closed" }, source: window })); });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { window.dispatchEvent(new MessageEvent("message", { data: { type: "pet_farm_closed" }, source })); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("which doors are dark on her screen", () => {
  it("goes with every read of her farm", async () => {
    const fetched = vi.fn(async (_url: string) => new Response("{}", { headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetched);
    await fetchCreatures("lab-child", ["math", "spelling"]); await fetchCreatures("lab-child");
    await waitFor(() => expect(fetched.mock.calls.map(([url]) => url)).toEqual(["/api/creatures/lab-child?dark=math,spelling", "/api/creatures/lab-child"]));
  });
});
