import { act, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PetOnTop } from "../components/PetOnTop";
import { petMayShow } from "../components/petOnTop/petPlaces";
import { CREATURE_CATALOG } from "../../../src/shared/capturedMonsterCatalog";

const whistle = vi.hoisted(() => vi.fn());
vi.mock("../components/petOnTop/petSounds", () => ({ playWhistle: whistle, playPetVoice: vi.fn() }));
vi.mock("../components/petOnTop/petStage", () => ({ canDrawPets3D: () => false, createPetStage: vi.fn(), petsDrawSlowly: vi.fn(), PET_BOX: 240, PET_UNDER: 44 }));

const SRC = resolve(__dirname, ".."), read = (path: string) => readFileSync(join(SRC, path), "utf8");
const row = (id: string, name: string, canCome = true, gone = false) => ({ id, name, canCome, gone });
const props = { pets: [row("lumipuff", "Pip"), row("starwhal", "Bubbles")], out: "lumipuff" as string | null, whistledAt: 0, calm: false, cheerKey: 0, companionSize: 0, onCall: vi.fn(), onHome: vi.fn() };
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("her pet on top of every page", () => {
  it("a tap makes it react and shows the way home; only the little house sends it home", () => {
    vi.useFakeTimers();
    render(<PetOnTop {...props} />);
    expect(screen.queryByRole("button", { name: "Send Pip home" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pet Pip" }));
    expect(props.onHome).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send Pip home" }));
    expect(props.onHome).toHaveBeenCalledTimes(1);
  });
  it("the house goes away by itself", () => {
    vi.useFakeTimers();
    render(<PetOnTop {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Pet Pip" }));
    act(() => vi.advanceTimersByTime(6000));
    expect(screen.queryByRole("button", { name: "Send Pip home" })).toBeNull();
  });
  it("with no pet out she has a whistle; it shows the pets that can come, and calling one whistles", () => {
    render(<PetOnTop {...props} out={null} pets={[...props.pets, row("dewbun", "Moss", false), row("frostkit", "Ice", true, true)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Whistle for a pet" }));
    expect(screen.queryByRole("button", { name: "Call Moss" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Call Ice" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Call Bubbles" }));
    expect(props.onCall).toHaveBeenCalledWith("starwhal");
    expect(whistle).toHaveBeenCalledWith("starwhal");
  });
  it("one pet needs no choosing: the whistle calls it", () => {
    render(<PetOnTop {...props} out={null} pets={[row("lumipuff", "Pip")]} />);
    fireEvent.click(screen.getByRole("button", { name: "Whistle for a pet" }));
    expect(props.onCall).toHaveBeenCalledWith("lumipuff");
  });
  it("no whistle when no pet can come, and none during schoolwork", () => {
    const { rerender } = render(<PetOnTop {...props} out={null} pets={[row("dewbun", "Moss", false)]} />);
    expect(screen.queryByRole("button", { name: "Whistle for a pet" })).toBeNull();
    rerender(<PetOnTop {...props} out={null} calm />);
    expect(screen.queryByRole("button", { name: "Whistle for a pet" })).toBeNull();
  });
  it("her companion whistles when she brings the pet, once for each call", () => {
    const { rerender } = render(<PetOnTop {...props} out={null} />);
    rerender(<PetOnTop {...props} whistledAt={5} />); rerender(<PetOnTop {...props} whistledAt={5} cheerKey={1} />);
    expect(whistle).toHaveBeenCalledTimes(1);
  });
  it("shows the flat picture when the computer does not draw 3D", () => {
    render(<PetOnTop {...props} />);
    expect(screen.getByTestId("pet-on-top").querySelector("img")).toHaveAttribute("src", CREATURE_CATALOG[0].imageSrc);
  });
  it("only the pet takes taps, above every other layer", () => {
    const css = read("components/PetOnTop.css"), rule = css.match(/\.pet-on-top\s*\{([^}]*)\}/)![1];
    expect(rule).toMatch(/pointer-events:\s*none/); expect(rule).toMatch(/position:\s*fixed/);
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? (["tests", "stories"].includes(name) ? [] : files(path)) : /\.(tsx?|css)$/.test(name) && !/PetOnTop\.css$/.test(name) ? [path] : []; });
    const others = files(SRC).flatMap((file) => [...readFileSync(file, "utf8").matchAll(/z-?index["']?\s*:\s*["']?(\d+)/gi)].map((match) => Number(match[1])));
    expect(Number(rule.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(Math.max(...others));
  });
});

// Owner, 2027-01-02: once she goes into the tutor world, every distraction is removed, like a testing centre.
describe("the tutor world has no pet", () => {
  const board = { tutorStage: null, hallway: false, farm: false, finished: false } as const;
  it.each(["curtain", "check", "waiting", "lesson", "practice"])("not at the %s", (tutorStage) => expect(petMayShow({ ...board, tutorStage })).toBe(false));
  it("is back once she steps out", () => { expect(petMayShow(board)).toBe(true); expect(petMayShow({ ...board, tutorStage: "door" })).toBe(true); });
  it("is not drawn in the 3D hallway, on her farm, or when the day is done", () => {
    expect(petMayShow({ ...board, hallway: true })).toBe(false); expect(petMayShow({ ...board, farm: true })).toBe(false); expect(petMayShow({ ...board, finished: true })).toBe(false);
  });
  it("the app asks that one rule, and FaceTime shows her pet too", () => {
    expect(read("App.tsx")).toMatch(/petMayShow\(\{[^}]*tutorStage: tutorScreen\?\.stage/);
    expect(read("App.tsx")).toMatch(/calm=\{[^}]*plannerBoardLaunch/);
    expect(read("components/CompanionShowroom.tsx")).toContain("<CallPet");
  });
  it("every kind of pet has its own small 3D file", () => {
    for (const { id } of CREATURE_CATALOG) expect(statSync(resolve(SRC, `../public/games/pet-farm/pets/${id}.glb`)).size).toBeLessThan(700_000);
  });
});
