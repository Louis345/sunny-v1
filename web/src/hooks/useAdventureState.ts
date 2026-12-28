import { useState, useEffect, type Dispatch, type SetStateAction } from "react";
import { resolveSunnyRuntimeConfig } from "../../../src/shared/runtimeConfig";

/** Minimal slice of voice session state the hook needs. */
export interface AdventureVoiceState {
  phase: string;
  canvas: {
    mode: string;
    karaokeWords?: string[];
  };
  karaokeStoryComplete?: boolean;
  error?: string | null;
  errorFatal?: boolean;
  childName?: string | null;
}

export interface UseAdventureStateResult {
  /** Effective child ID: null when a voice error is present (so error UI surfaces). */
  adventureChildId: string | null;
  setAdventureChildId: Dispatch<SetStateAction<string | null>>;
  /** Effective node screen: null when no adventure child is active. */
  activeNodeScreen: { x: number; y: number } | null;
  setActiveNodeScreen: Dispatch<SetStateAction<{ x: number; y: number } | null>>;
  /** True when the karaoke reading overlay should be shown. */
  karaokeReadingActive: boolean;
  /** Derived from karaokeReadingActive — no independent state. */
  companionMuted: boolean;
  /** The child whose companion/profile should be loaded. */
  activeProfileChildId: string | null;
}

export function useAdventureState(
  voiceState: AdventureVoiceState,
  adventureMapEnabled: boolean,
): UseAdventureStateResult {
  // Lazy init: read VITE_DIAG_CHILD_ID once at mount; no mount effect needed.
  const [adventureChildId, setAdventureChildId] = useState<string | null>(() => {
    if (!adventureMapEnabled) return null;
    // The way back to "who is playing?" (useSwitchChild): nobody is chosen, whatever child the kiosk was started for.
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("picker") === "1") return null;
    // The earned call's goodbye returns to "/?child=<id>", her own map, not the picker (BUGS.md 2026-11-07).
    const fromAddress = typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("child")?.trim().toLowerCase() ?? null;
    if (fromAddress && /^[a-z][a-z0-9-]{0,31}$/.test(fromAddress)) {
      console.log(` 🎮 [adventure] [child-from-address] [${fromAddress}]`);
      return fromAddress;
    }
    return resolveSunnyRuntimeConfig(import.meta.env as Record<string, string>).childId;
  });

  const [activeNodeScreen, setActiveNodeScreen] = useState<{
    x: number;
    y: number;
  } | null>(null);

  // Derived — no state, no effects.
  const karaokeReadingActive =
    voiceState.phase === "active" &&
    voiceState.canvas.mode === "karaoke" &&
    (voiceState.canvas.karaokeWords?.length ?? 0) > 0 &&
    !voiceState.karaokeStoryComplete;

  const companionMuted = karaokeReadingActive;

  // When a voice error arrives while the map is visible, clear the stored child ID
  // so the picker error UI can surface. The derived effectiveChildId is already null
  // in the same render; this effect cleans up the stored value for future renders.
  useEffect(() => {
    if (
      adventureMapEnabled &&
      adventureChildId &&
      voiceState.error &&
      voiceState.errorFatal
    ) {
      setAdventureChildId(null);
    }
  }, [adventureMapEnabled, adventureChildId, voiceState.error, voiceState.errorFatal]);

  // Derived: suppress child ID display while an error is active.
  const effectiveChildId =
    adventureMapEnabled && voiceState.error && voiceState.errorFatal
      ? null
      : adventureChildId;

  // Derived: activeNodeScreen is only meaningful when a child is on the map.
  const effectiveNodeScreen = effectiveChildId ? activeNodeScreen : null;

  const activeProfileChildId =
    effectiveChildId ??
    (voiceState.phase === "active"
      ? (voiceState.childName?.trim().toLowerCase() ?? null)
      : null);

  return {
    adventureChildId: effectiveChildId,
    setAdventureChildId,
    activeNodeScreen: effectiveNodeScreen,
    setActiveNodeScreen,
    karaokeReadingActive,
    companionMuted,
    activeProfileChildId,
  };
}
