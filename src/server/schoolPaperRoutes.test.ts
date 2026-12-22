import express from "express";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { answeredQuestions, ask, openQuestions, readJson } from "../scripts/schoolPaperQuestions";
import { paperLink, setupSchoolPaperRoutes } from "./schoolPaperRoutes";

// The page holds children's school papers, so nothing is served without the key from the parent's message. Invented data.
let dataDir: string, server: Server, base: string, key: string, id: string;
beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {});
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-paper-page-"));
  fs.writeFileSync(path.join(dataDir, "paper.txt"), "invented paper"); fs.writeFileSync(path.join(dataDir, "secret.txt"), "secret");
  key = new URL(paperLink(dataDir)).searchParams.get("k")!;
  id = ask(dataDir, new Date(), "x", { kind: "test-date", child: "ada", text: "When is <b>the test</b>?", askDate: true, item: path.join(dataDir, "paper.txt"), options: [{ id: "keep", label: "Keep" }], data: {} })!.id;
  const app = express(); setupSchoolPaperRoutes(app, dataDir);
  server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { await new Promise(resolve => server.close(resolve)); fs.rmSync(dataDir, { recursive: true, force: true }); vi.restoreAllMocks(); });
const post = (url: string, body: Record<string, string>) => fetch(`${base}${url}`, { method: "POST", body: new URLSearchParams(body), redirect: "manual" });

it("shows nothing and accepts nothing without the key", async () => {
  for (const url of ["/papers", "/papers?k=wrong", `/papers/${id}/file`, `/papers/${id}/file?k=${"x".repeat(key.length)}`]) expect((await fetch(`${base}${url}`)).status).toBe(404);
  expect((await post(`/papers/${id}`, { option: "keep" })).status).toBe(404);
  expect(openQuestions(dataDir)).toHaveLength(1);
});
it("shows the question as text, serves only that question's paper, and saves a date", async () => {
  const html = await (await fetch(`${base}/papers?k=${key}`)).text();
  expect(html).toContain("&#60;b&#62;the test"); expect(html).not.toContain("<b>the test");
  expect(await (await fetch(`${base}/papers/${id}/file?k=${key}`)).text()).toBe("invented paper");
  expect((await fetch(`${base}/papers/..%2Fsecret.txt/file?k=${key}`)).status).toBe(404);
  expect((await post(`/papers/${id}?k=${key}`, { date: "2030-04-11" })).status).toBe(303);
  expect(answeredQuestions(dataDir)[0]!.answer).toEqual({ date: "2030-04-11" });
});
it("refuses an answer that was not offered, and a reported mistake brings every receipt back", async () => {
  expect((await post(`/papers/${id}?k=${key}`, { option: "other" })).status).toBe(400);
  expect((await post(`/papers/${id}?k=${key}`, { date: "soon" })).status).toBe(400);
  expect(openQuestions(dataDir)).toHaveLength(1);
  fs.writeFileSync(path.join(dataDir, "paper-trust.json"), JSON.stringify({ clean: 20 }));
  expect((await post(`/papers/mistake?k=${key}`, { note: "wrong word" })).status).toBe(200);
  expect(readJson(path.join(dataDir, "paper-trust.json"), { clean: 1 }).clean).toBe(0);
});
