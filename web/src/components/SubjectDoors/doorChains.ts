import type { BarSection } from "../../../../src/shared/subjectDoor";
import type { DoorDomain } from "./subjectDoorArt";

/**
 * The big door's chains (owner, 2026-12-21): the picture of her one bar on the door itself. One link is one of her own
 * right answers still needed in a subject, in that subject door's colour. Links fall when she comes back to her
 * hallway, one for each right answer since she last saw the door; they never grow back (the server's count never grows).
 */
export type DoorChain = { domain: DoorDomain; need: number; /** Links on the door before any fall. */ left: number; /** Links that fall now. */ drop: number };

export const LINKS_PER_CHAIN = 10;
export const MAX_CHAINS = 4;

/** Ten links to a chain; a big count keeps to four chains with more links on each. */
export function chainLayout(need: number): { chains: number; per: number } {
  const chains = Math.max(1, Math.min(MAX_CHAINS, Math.ceil(need / LINKS_PER_CHAIN)));
  return { chains, per: Math.ceil(need / chains) };
}

/** Her reps as this kiosk last drew them on the door (child, subject). A reload forgets: the door is then drawn as it stands. */
const seen = new Map<string, number>();
const key = (childId: string, domain: DoorDomain) => `${childId}:${domain}`;
export function forgetDoorChains(): void { seen.clear(); }

/** The door has shown these sections: nothing in them is owed a fall any more. */
export function rememberDoorChains(childId: string, sections: BarSection[]): void {
  for (const section of sections) seen.set(key(childId, section.domain), Math.min(section.reps, section.need));
}

/** Her chains now: what is on the door, and what falls because she earned it since the door last showed. */
export function doorChains(childId: string, sections: BarSection[]): DoorChain[] {
  return sections.map((section) => {
    const reps = Math.min(section.reps, section.need), last = seen.get(key(childId, section.domain));
    // Never seen, or fewer reps than last time (new homework in this subject): drawn as it stands.
    const from = last === undefined || last > reps ? reps : last;
    return { domain: section.domain, need: section.need, left: section.need - from, drop: reps - from };
  });
}

/** Whole chains gone against all her chains: the prize curtain's meter. */
export function chainsGone(chains: DoorChain[]): { gone: number; total: number } {
  return chains.reduce((sum, chain) => {
    const layout = chainLayout(chain.need);
    return { gone: sum.gone + Math.min(layout.chains, Math.floor((chain.need - chain.left) / layout.per)), total: sum.total + layout.chains };
  }, { gone: 0, total: 0 });
}
