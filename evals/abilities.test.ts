import { afterEach, describe, expect, it, vi } from "vitest";
import { abilitiesIn, companions, missingIn, requestFor, surfaces } from "./abilities";

/**
 * Lab invariant (2026-12-29): a child asked her companion to mute herself; she said she had no mute, and later said she was
 * muted and was not. The tool could do it, and on that screen nothing had told her.
 * Why a child caught it: she asked. Why the logs did not: a "no" is an ordinary reply, and the usage line names the tool,
 * not the types inside it. Why the lab did not: tests called the mute directly, or counted tool names, and the listening
 * eval writes its own one-line description of her tools.
 */
vi.mock("../src/agents/elli/run", () => ({ runAgent: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());

describe.each(surfaces)("on the %s", (surface) => {
  it("every companion is told each thing she can do there", async () => {
    vi.stubEnv("ADVENTURE_MAP", "true");
    const untold = new Set<string>();
    for (const id of companions) {
      const abilities = abilitiesIn(await requestFor(id, surface, "Hello."));
      expect(abilities.length).toBeGreaterThan(3);
      for (const one of abilities) if (!one.told) untold.add(`${one.id}: ${one.named ? "name only" : "never mentioned"}, ${id}`);
    }
    expect([...untold]).toEqual([]);
  });
});

it("knows what is truly out of reach: nothing on a call, no mute in the showroom", async () => {
  expect(missingIn(await requestFor(companions[0]!, "call", "Hello."))).toEqual([]); // her pet comes on calls too since 2027-01-02
  expect(missingIn(await requestFor(companions[0]!, "showroom", "Hello."))).toEqual(expect.arrayContaining(["mute"]));
});
