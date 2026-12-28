import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openWayBackLab } from "./fixtures/wayBackLab";

/**
 * Human-caught 2026-12-27: to change child, the companion had to be closed and restarted, and some screens had no way
 * back at all. Why the human caught it: they stood in front of it. Why logs missed it: a screen without a way out logs
 * nothing. Why the lab missed it: each screen was tested alone; no test walked in and out of all of them.
 * This walk uses the real web app and a stand-in server. One rule: the way back is one picture, top left, one level up.
 */
let lab: Awaited<ReturnType<typeof openWayBackLab>>, page: Page;
beforeAll(async () => { lab = await openWayBackLab(); }, 120_000);
afterAll(async () => { await lab?.close(); });
beforeEach(async () => {
  await page?.close();
  await expect.poll(() => lab.open.size).toBe(0);
  Object.assign(lab.state, { board: "board", fatal: null, sessionEndMs: 50 });
  for (const kept of [lab.messages, lab.posts, lab.errors, lab.logs]) kept.length = 0;
  for (const kept of [lab.answered, lab.check, lab.domains]) for (const child of Object.keys(kept)) delete kept[child];
  page = await lab.newPage();
});

const button = (name: string | RegExp) => page.getByRole("button", { name });
const enter = async (child = "Moss") => {
  await page.goto(`${lab.url}?sunnyKioskToken=lab`);
  await button(new RegExp(child)).click();
};
/** The one way back on screen: exactly one, top left, a picture without words, really on top. */
const wayBack = async (name: string) => {
  const back = button(name);
  await back.waitFor({ state: "visible" });
  expect(await page.locator("[data-way-back]:visible").count()).toBe(1);
  await expect.poll(() => back.boundingBox()).toEqual({ x: 16, y: 16, width: 84, height: 84 }); // one screen may be handing over to the next
  expect((await back.textContent())?.trim()).toBe("");
  expect(await page.evaluate(() => Boolean((globalThis as any).document.elementFromPoint(58, 58)?.closest("[data-way-back]")))).toBe(true);
  return back;
};
const session = () => lab.messages.filter((message) => ["start_session", "end_session", "(closed)"].includes(message.type)).map((message) => `${message.type}${message.child ? `:${message.child}` : ""}`);

describe("every screen goes one level up", { timeout: 90_000 }, () => {
  it("a game goes to her map, her map to her doors, her doors to who is playing", async () => {
    await enter();
    await button("reading door").click();
    await button(/Word stop/).click();
    await (await wayBack("Back to map")).click();
    await button(/Space stop/).click(); // a game in its own frame
    await page.locator("iframe").first().waitFor();
    await (await wayBack("Back to map")).click();
    await (await wayBack("back to my doors")).click();
    await button("reading door").waitFor();
    await (await wayBack("who is playing")).click();
    await button(/Fern/).waitFor();
    expect(lab.errors).toEqual([]);
  });

  it("a first check goes to her doors, keeps her session, and opens again at the words she has not done", async () => {
    lab.state.board = "first-check";
    await enter();
    await button("spelling door").click();
    await button("Hear the word").waitFor();
    await button("q").first().click();
    await button("Submit").click();
    await expect.poll(() => lab.answered.moss?.length).toBe(1);
    await (await wayBack("Leave Discovery")).click();
    await button("reading door").waitFor();
    expect(session()).toEqual(["start_session:Moss"]); // still her session, and nothing was finished
    expect(lab.posts.some((post) => /complete/.test(post.url))).toBe(false);
    await button("spelling door").click();
    await button("Hear the word").waitFor();
    await wayBack("Leave Discovery");
    await expect.poll(() => lab.logs.filter((line) => line.includes("[discovery-entry] [direct-launch]")).length).toBe(2);
    expect(lab.answered.moss).toHaveLength(1);
  });

  it("the tutor's stage and check go back to her doors, and the check opens at the question she was on", async () => {
    await enter();
    await button("tutor door").click();
    await (await wayBack("Leave")).click();
    await button("reading door").waitFor();
    await wayBack("who is playing");
    await button("tutor door").click();
    await page.locator(".pr-go.show").click({ force: true }); // it pulses, so it never counts as standing still
    await page.getByText("Round 16 to the nearest ten.").waitFor();
    await button("2").click(); await button("0").click(); await button("Done").click();
    await page.getByText("Round 26 to the nearest ten.").waitFor();
    await (await wayBack("Leave")).click();
    await button("tutor door").click();
    await page.locator(".pr-go.show").click({ force: true }); // it pulses, so it never counts as standing still
    await page.getByText("Round 26 to the nearest ten.").waitFor();
    expect(lab.check.moss).toHaveLength(1);
  });

  it.each([
    ["a waiting screen, to her doors", "waiting", "back to my doors", "reading door"],
    ["a map with no doors behind it", "no-doors", "who is playing", /Fern/],
    ["a board that is missing", "missing", "who is playing", /Fern/],
    ["a board that never loads", "never-loads", "who is playing", /Fern/],
  ] as const)("%s", async (_name, board, label, lands) => {
    lab.state.board = board;
    await enter();
    if (board === "waiting") await button("spelling door").click();
    await (await wayBack(label)).click();
    await button(lands).waitFor();
  });

  it.each([true, false])("a session that could not start (retryable %s)", async (retryable) => {
    lab.state.fatal = { retryable };
    await enter();
    await (await wayBack("who is playing")).click();
    await button(/Fern/).waitFor();
  });
});

describe("changing child", { timeout: 90_000 }, () => {
  const switchTo = async (child: string) => { await (await wayBack("who is playing")).click(); await button(new RegExp(child)).click(); };

  it("ends the first child's session before the second one's starts, and shows nothing of hers", async () => {
    await enter("Moss");
    await button("reading door").waitFor();
    await expect.poll(session).toEqual(["start_session:Moss"]);
    await switchTo("Fern");
    await button("reading door").waitFor();
    await expect.poll(session).toEqual(["start_session:Moss", "end_session", "(closed)", "start_session:Fern"]);
    expect(lab.open.size).toBe(1); // no line of hers is left open
    const sound = lab.messages.slice(lab.messages.findIndex((message) => message.type === "end_session")).filter((message) => message.type === "audio" && message.socket === 1);
    expect(sound).toEqual([]); // her microphone stopped at the tap
    lab.posts.length = 0;
    await button("reading door").click();
    await button(/Word stop/).waitFor();
    expect(await page.content()).not.toMatch(/moss/i);
    expect(JSON.stringify(lab.posts)).not.toMatch(/moss/i);
    // And back: the first child's place is still hers.
    await (await wayBack("back to my doors")).click();
    await button("reading door").waitFor();
    await switchTo("Moss");
    await button("tutor door").waitFor();
    await expect.poll(() => session().at(-1)).toBe("start_session:Moss");
    expect(lab.errors).toEqual([]);
  });

  it("two taps leave once, and a server that never says goodbye does not hold her", async () => {
    lab.state.sessionEndMs = -1;
    await enter("Moss");
    await expect.poll(session).toEqual(["start_session:Moss"]);
    await (await wayBack("who is playing")).dblclick();
    await button(/Fern/).waitFor();
    expect(session()).toEqual(["start_session:Moss", "end_session", "(closed)"]);
  });
});
