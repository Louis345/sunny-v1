import { setGameSfxSensory } from "../utils/gameSfx";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CREATURE_CATALOG } from "../../../src/shared/capturedMonsterCatalog";
import type { PetFarmView } from "../../../src/shared/petFarmRules";
import { FarmButton, PetFarmOverlay } from "../components/PetFarmOverlay";
import { kioskScreenReport } from "../utils/kioskScreenReport";

const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
beforeEach(() => { posts.length = 0; vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { posts.push({ url, body: JSON.parse(String(init?.body)) }); return { ok: true }; })); });
afterEach(() => vi.unstubAllGlobals());

const pet = (id: string, more = {}) => ({ id, name: id, bond: 40, stars: 0, along: false, canCome: true, food: 0.8, round: 0, thin: 0, gone: false, ...more });
const farm = (more: Partial<PetFarmView> = {}): PetFarmView => ({ coins: 10, pets: [pet("dewbun"), pet("glowmoth")], shop: [{ id: "prismane", books: 0, needs: 10 }], dreamId: null, waitingBooks: 0,
  food: { candy: 0, berry: 0, carrot: 0, soup: 0 }, prices: { candy: 5, berry: 15, carrot: 20, soup: 35 }, ...more });
const face = () => screen.getByTestId("farm-button").querySelector("img")!.getAttribute("src");

describe("the round farm button", () => {
  it("is a picture with no words, and shows her even before she has a pet", () => {
    render(<FarmButton place="doors" farm={farm({ pets: [], dreamId: "prismane" })} onOpen={() => undefined} />);
    expect(screen.getByTestId("farm-button").textContent).toBe("");
    expect(face()).toContain("prismane");
  });
  it("shows the pet that needs her most, a book when schoolwork is waiting, and never a pet that floated away", () => {
    const { rerender } = render(<FarmButton place="map" farm={farm({ pets: [pet("dewbun", { gone: true, food: 0 }), pet("frostkit"), pet("glowmoth", { food: 0.1 })] })} onOpen={() => undefined} />);
    expect(face()).toContain("glowmoth");
    expect(screen.getByTestId("farm-button-hungry")).toBeInTheDocument();
    rerender(<FarmButton place="map" farm={farm({ waitingBooks: 2 })} onOpen={() => undefined} />);
    expect(screen.getByTestId("farm-button-book")).toBeInTheDocument();
  });
  it("waits until her farm is known", () => {
    render(<FarmButton place="map" farm={undefined} onOpen={() => undefined} />);
    expect(screen.queryByTestId("farm-button")).not.toBeInTheDocument();
  });
});

// Full-screen rule: every child-facing full screen has a visible way out, here even when the farm page never loads.
describe("the farm screen", () => {
  it("has a picture way out from the first moment, and her visit is recorded when she leaves", () => {
    const onClose = vi.fn();
    const { unmount } = render(<PetFarmOverlay childId="lab-child" onClose={onClose} />);
    expect(screen.getByTestId("pet-farm")).toHaveAttribute("data-ready", "false");
    const out = screen.getByRole("button", { name: "Leave the farm" });
    expect(out.textContent).toBe("");
    expect(out.querySelector("svg")).not.toBeNull();
    fireEvent.click(out);
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => unmount());
    expect(posts).toEqual([{ url: "/api/game-play/lab-child", body: expect.objectContaining({ gameId: "pet-farm", from: "farm", endedBy: "left" }) }]);
  });
  it("her companion is told the farm is what she sees", () => {
    const base = { packet: null, packetLoading: false, sessionReady: true, directDiscovery: false, waiting: null, heldStatusShown: false, launch: null };
    expect(kioskScreenReport({ ...base, farm: true })).toEqual({ screen: "farm" });
    expect(kioskScreenReport({ ...base, farm: true, finished: true })).toEqual({ screen: "resting" });
  });
  it("the page, its model and a portrait for every pet are in the app, and the scene knows every pet", () => {
    const web = resolve(__dirname, "../../public"), scene = readFileSync(resolve(__dirname, "../games/petFarm.ts"), "utf8");
    expect(existsSync(`${web}/games/pet-farm.html`) && existsSync(`${web}/games/pet-farm/farm.glb`)).toBe(true);
    for (const { id, imageSrc } of CREATURE_CATALOG) {
      expect(existsSync(web + imageSrc), id).toBe(true);
      expect(scene).toContain(`\n ${id}:{home:`);
    }
  });
});

describe("the farm's sound", () => {
  it("is told the child's sound settings, so a quiet child gets a quiet farm", () => {
    setGameSfxSensory({ soundEnabled: false, soundVolume: 0.3, soundBrightness: "soft" });
    render(<PetFarmOverlay childId="kid-a" onClose={() => undefined} />);
    const query = new URL((screen.getByTitle("Pet farm") as HTMLIFrameElement).src).searchParams;
    expect(JSON.parse(query.get("sound")!)).toMatchObject({ soundEnabled: false, soundVolume: 0.3, soundBrightness: "soft" });
    setGameSfxSensory(null);
  });
});
