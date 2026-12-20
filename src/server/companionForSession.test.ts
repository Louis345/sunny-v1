import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as loader from "../companions/loader";
import type { ChildName, CompanionConfig } from "../companions/loader";

/**
 * One resolver, step 1 (companion swap plan): the live voice session and the psychologist take the companion from the
 * child's chart (Law 12), never from a map keyed by the child's name. Until this holds, changing the chart would show
 * one companion on screen while another one talks.
 */
type Resolver = (childName: ChildName, chartCompanionId: string | (() => string)) => CompanionConfig;
const resolver = () => Reflect.get(loader, "companionForSession") as Resolver | undefined;
const source = (relative: string) => fs.readFileSync(path.join(__dirname, "..", relative), "utf8");

describe("the live session's companion comes from her chart", () => {
  it("gives the companion her chart names, whichever child she is", () => {
    const companionForSession = resolver();
    expect(typeof companionForSession).toBe("function");
    expect(companionForSession!("creator", "matilda").name).toBe("Matilda");
    expect(companionForSession!("creator", "elli").name).toBe("Elli");
  });

  it("keeps the child she is with on the companion", () => {
    expect(resolver()?.("creator", "matilda").childName).toBe("creator");
  });

  it("keeps the creator kiosk's companion", () => {
    expect(resolver()?.("creator", "creator").name).toBe("Charlotte");
  });

  it("degrades to Elli for an id it does not know, so the session still starts", () => {
    expect(resolver()?.("creator", "not-a-companion").name).toBe("Elli");
  });

  it("degrades to Elli when her chart cannot be read, so the session still starts", () => {
    expect(resolver()?.("creator", () => { throw new Error("chart unreadable"); }).name).toBe("Elli");
  });

  it("still wakes to every known companion's name", () => {
    expect(loader.COMPANION_WAKE_NAMES).toEqual(expect.arrayContaining(["Elli", "Matilda", "Charlotte"]));
  });

  it("leaves no map from a child's name to a companion", () => {
    expect("COMPANIONS_BY_CHILD" in loader).toBe(false);
    expect("getCompanionConfig" in loader).toBe(false);
  });

  it("is what the session and the psychologist use", () => {
    const session = source("server/session-manager.ts"), psychologist = source("agents/psychologist/psychologist.ts");
    expect(session).toContain("companionForSession(");
    expect(session).not.toContain("getCompanionConfig");
    expect(psychologist).not.toContain("getCompanionConfig");
  });
});
