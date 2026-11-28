import { useEffect, useRef, useState } from "react";
import { useCreatureIdleLife } from "../hooks/useCreatureIdleLife";
import "./CreatureEncounter.css";
import type { CapturedMonsterConfig } from "../../../src/shared/capturedMonsterCatalog";
import { creatureArtStyle } from "./CreatureEncounterReveal";
import { playSparkOrbSfx } from "../utils/sparkOrbSfx";

export const SIDEKICK_CHEER_MS = 1_200;
/** With nothing happening for this long, the sidekick dozes off (wakes on the next right answer). */
export const SIDEKICK_SLEEP_MS = 20_000;

type SidekickMood = "idle" | "cheer" | "sleep";

/** The recalled creature riding along next to Elli (owner, 2026-11-08). It reacts to her right answers and
 * goes home when she taps it. Pure presentation: it never touches learning evidence. */
export function SidekickBuddy({
  creature,
  nickname,
  cheerKey,
  onDismiss,
  placement = "beside-companion",
  companionSize = 188,
}: {
  creature: CapturedMonsterConfig;
  nickname: string;
  /** Bump this on each right answer to make the sidekick cheer. */
  cheerKey: number;
  onDismiss: () => void;
  /** beside-companion floats it on the kiosk's top layer just left of Elli's portrait; inline leaves layout to the parent. */
  placement?: "beside-companion" | "inline";
  /** The companion portrait's size (summoned 188, collapsed 68, 0 when no portrait shows), so it stays just beside it. */
  companionSize?: number;
}) {
  const [mood, setMood] = useState<SidekickMood>("idle");
  const firstKey = useRef(cheerKey);
  // Silent fidgets: a chirp every few seconds next to her homework would pull her attention.
  const idleFidget = useCreatureIdleLife({ active: mood === "idle", label: "sidekick" });

  useEffect(() => {
    if (cheerKey === firstKey.current) return;
    setMood("cheer");
    playSparkOrbSfx("chirp");
    const timer = window.setTimeout(() => setMood("idle"), SIDEKICK_CHEER_MS);
    return () => window.clearTimeout(timer);
  }, [cheerKey]);

  useEffect(() => {
    if (mood !== "idle") return;
    const timer = window.setTimeout(() => setMood("sleep"), SIDEKICK_SLEEP_MS);
    return () => window.clearTimeout(timer);
  }, [mood, cheerKey]);

  const buddy = (
    <button
      type="button"
      className="sidekick-buddy"
      data-testid="sidekick-buddy"
      data-mood={mood}
      data-idle-life={mood === "idle" ? "breathing" : undefined}
      data-idle-fidget={mood === "idle" && idleFidget ? idleFidget : undefined}
      data-rarity={creature.rarity}
      aria-label={`Send ${nickname} home`}
      onClick={() => {
        console.log(` 🎮 [sidekick] [dismiss] [tapped] creature=${creature.id}`);
        onDismiss();
      }}
    >
      {mood === "cheer" ? <span className="sidekick-buddy__sparkles" aria-hidden="true">✦ ✧ ✦</span> : null}
      {mood === "sleep" ? <span className="sidekick-buddy__zzz" aria-hidden="true">z z Z</span> : null}
      <img className="sidekick-buddy__art" src={creature.imageSrc} alt="" aria-hidden="true" style={creatureArtStyle(creature)} />
      <span className="sidekick-buddy__name">{nickname}</span>
    </button>
  );
  if (placement === "inline") return buddy;
  // Floats above every kiosk screen like a desktop pet (owner, 2026-11-28); the wrapper never takes taps.
  return (
    <div
      className="sidekick-float"
      data-testid="sidekick-float"
      style={{ right: companionSize > 0 ? 16 + companionSize + 8 : 16, bottom: companionSize > 100 ? 64 : 16 }}
    >
      {buddy}
    </div>
  );
}
