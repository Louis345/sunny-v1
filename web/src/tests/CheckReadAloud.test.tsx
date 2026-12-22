import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";

/**
 * TUTOR-05 lab invariant: her checks were text only, so a child whose chart asks for read-aloud was tested on reading
 * as much as on the skill. The narrator (ElevenLabs, never a browser voice) reads each question; she can hear it again;
 * each answer tells the server whether its question was read to her.
 */
const prize = { id: "game:chess", name: "Chess", previewVideo: "/v.webm", poster: "/p.jpg" };
const items = [
  { id: "rounding:day0:1", prompt: "Round 46 to the nearest ten.", transfer: "near" as const },
  { id: "rounding:day0:2", prompt: "Round 83 to the nearest ten.", transfer: "near" as const },
];

function stub(view: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    void init;
    if (url.endsWith("/say")) return new Response("mp3", { status: 200, headers: { "content-type": "audio/mpeg" } });
    if (url.endsWith("/answer")) return new Response(JSON.stringify({ saved: true, finished: false }), { status: 200 });
    if (url.startsWith("/api/bonus/") && !url.includes("/start")) return new Response(JSON.stringify({ enabled: true, meter: { filled: 0, total: 5, unlocked: false }, prize, ...view }), { status: 200 });
    return new Response("{}", { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const said = (fetchMock: ReturnType<typeof stub>) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/say")).map(([, init]) => JSON.parse(String(init?.body)).text);
const answered = (fetchMock: ReturnType<typeof stub>) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/answer")).map(([, init]) => JSON.parse(String(init?.body)));

async function openCheck() {
  render(<BonusLayer childId="demo-child" inHallway onCompanion={() => {}} />);
  const door = await screen.findByRole("button", { name: "tutor door" });
  await act(async () => { fireEvent.click(door); });
  await screen.findByText("Round 46 to the nearest ten.");
}

describe("read-aloud on her checks (TUTOR-05)", () => {
  beforeEach(() => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (this: HTMLMediaElement) { setTimeout(() => this.dispatchEvent(new Event("ended")), 0); });
  });
  afterEach(() => { forgetBonusSessions(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("the narrator reads each question, she can hear it again, and each answer says it was read", async () => {
    const fetchMock = stub({ phase: "check", checkpoint: "day0", skill: "rounding", items, readAloud: true });
    await openCheck();
    await waitFor(() => expect(said(fetchMock)).toEqual(["Round 46 to the nearest ten."]));
    const again = screen.getByRole("button", { name: "Hear it" });
    expect(again.textContent ?? "").not.toMatch(/[a-z]/i); // a picture, not words
    await act(async () => { fireEvent.click(again); });
    await waitFor(() => expect(said(fetchMock)).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await waitFor(() => expect(answered(fetchMock)).toHaveLength(1));
    expect(answered(fetchMock)[0]).toMatchObject({ itemId: "rounding:day0:1", response: "5", readAloud: true });
    await screen.findByText("Round 83 to the nearest ten.");
    await waitFor(() => expect(said(fetchMock)).toContain("Round 83 to the nearest ten."));
  });

  it("a question whose voice failed is answered as not read", async () => {
    const fetchMock = stub({ phase: "check", checkpoint: "day0", skill: "rounding", items, readAloud: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    (HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => { throw new Error("blocked"); });
    await openCheck();
    await waitFor(() => expect(said(fetchMock)).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await waitFor(() => expect(answered(fetchMock)).toHaveLength(1));
    expect(answered(fetchMock)[0].readAloud).toBe(false);
  });

  // TUTOR-05 review (another company's reviewer, by tracing the code): a late voice could read the previous question or
  // speak after she left, and "read to her" was recorded the moment playback started.
  it("an answer given while the question is still being read is not counted as read to her", async () => {
    const fetchMock = stub({ phase: "check", checkpoint: "day0", skill: "rounding", items, readAloud: true });
    (HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => {}); // never ends
    await openCheck();
    await waitFor(() => expect(said(fetchMock)).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await waitFor(() => expect(answered(fetchMock)).toHaveLength(1));
    expect(answered(fetchMock)[0].readAloud).toBe(false);
  });

  it("a voice that arrives after she left, or after she moved on, never plays", async () => {
    let release: (() => void) | null = null;
    const fetchMock = stub({ phase: "check", checkpoint: "day0", skill: "rounding", items, readAloud: true });
    const plain = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/say")) { await new Promise<void>((r) => { release = r; }); return new Response("mp3", { status: 200, headers: { "content-type": "audio/mpeg" } }); }
      return plain(url, init);
    });
    const play = HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>;
    await openCheck();
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    await act(async () => { release!(); await new Promise((r) => setTimeout(r, 20)); });
    expect(play).not.toHaveBeenCalled();
  });

  it("without read-aloud in her chart: no voice, no button, and the answer carries nothing extra", async () => {
    const fetchMock = stub({ phase: "check", checkpoint: "day0", skill: "rounding", items });
    await openCheck();
    expect(screen.queryByRole("button", { name: "Hear it" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await waitFor(() => expect(answered(fetchMock)).toHaveLength(1));
    expect(said(fetchMock)).toEqual([]);
    expect(answered(fetchMock)[0]).not.toHaveProperty("readAloud");
  });
});
