import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Owner, 2026-12-22: behind the big door the picker showed the call page's camera button (it reads as "play"), on her
// own companion first; a tap on it left the battle at once. She now picks a challenger, with a battle picture.
const stage = vi.fn((_props: Record<string, unknown>) => null);
vi.mock("../components/neon/NeonPickerStage", () => ({ NeonPickerStage: (props: Record<string, unknown>) => stage(props) }));
import { FaceOffPage } from "../FaceOffPage";

const who = (id: string) => ({ id, name: id, body: `/${id}.vrm`, wearing: id === "b" ? { outfitItemId: "outfit:b" } : null });
beforeEach(() => {
  stage.mockClear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ available: true, offerId: "o", current: who("mine"), challengers: [who("a"), who("b")] }) })));
  vi.stubGlobal("location", { ...window.location, search: "?child=tester", assign: vi.fn() });
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("picking a challenger", () => {
  it("offers only challengers, under a battle picture, with the house as the way out", async () => {
    render(<FaceOffPage />);
    await waitFor(() => expect(stage).toHaveBeenCalled());
    const props = stage.mock.calls.at(-1)![0] as { entries: Array<{ id: string }>; action: string };
    expect(props.entries.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(props.action).toBe("battle");
    // 2026-12-24: the children dressed their companions, and the picker showed everyone in their first clothes.
    expect(stage.mock.calls.at(-1)![0].entries).toMatchObject([{ id: "a", wearing: null }, { id: "b", wearing: { outfitItemId: "outfit:b" } }]);
    expect(screen.getByRole("button", { name: /board|doors|home/i })).toBeTruthy();
  });
});
