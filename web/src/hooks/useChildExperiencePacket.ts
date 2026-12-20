import { useCallback, useEffect, useRef, useState } from "react";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";

export type ChildExperiencePacketState = {
  packet: ChildExperiencePacket | null;
  loading: boolean;
  error: string | null;
  refreshPacket: () => Promise<ChildExperiencePacket | null>;
  /** Reads the packet without putting it on screen; `apply` does that. Null when the read failed. */
  loadPacket: () => Promise<LoadedPacket | null>;
};
export type LoadedPacket = { packet: ChildExperiencePacket; apply: () => void };

type ChildExperiencePacketSnapshot = Omit<ChildExperiencePacketState, "refreshPacket" | "loadPacket"> & {scope:string|null};

async function fetchPacket(childId: string): Promise<ChildExperiencePacket> {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`/api/child-experience/${encodeURIComponent(childId)}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`child_experience_${res.status}`);
    return await res.json() as ChildExperiencePacket;
  } finally {
    clearTimeout(deadline);
  }
}

export function useChildExperiencePacket(
  childId: string | null,
  enabled: boolean,
): ChildExperiencePacketState {
  const scope = enabled ? childId?.trim().toLowerCase() || null : null;
  const [state, setState] = useState<ChildExperiencePacketSnapshot>({
    scope:null,
    packet: null,
    loading: false,
    error: null,
  });
  const loadRef = useRef<(() => Promise<LoadedPacket | null>) | null>(null);
  const loadPacket = useCallback(() => loadRef.current?.() ?? Promise.resolve(null), []);
  const refreshPacket = useCallback(() => loadPacket().then((loaded) => { loaded?.apply(); return loaded?.packet ?? null; }), [loadPacket]);

  useEffect(() => {
    if (!scope) {
      setState({ scope, packet: null, loading: false, error: null });
      return;
    }

    let cancelled = false;
    let requestSequence = 0, applied = 0;
    setState({ scope, packet: null, loading: true, error: null });

    const load = () => {
      const requestId = ++requestSequence;
      return fetchPacket(scope)
      .then((packet) => ({
        packet,
        // Never an older read over a newer one.
        apply: () => {
          if (cancelled || requestId < applied) return;
          applied = requestId;
          setState((prev) => ({ ...prev, packet, loading: false, error: null }));
        },
      }))
      .catch((err: unknown) => {
        console.warn(" 🎮 [child-experience] [refresh] [unavailable]", err);
        if (!cancelled && requestId === requestSequence) {
          const message = err instanceof Error ? err.message : String(err);
          setState((prev) => ({ ...prev, loading: false, error: message }));
        }
        return null;
      });
    };
    loadRef.current = load;

    void refreshPacket();

    return () => {
      cancelled = true;
      if (loadRef.current === load) loadRef.current = null;
    };
  }, [scope, refreshPacket]);

  return scope === state.scope
    ? {packet:state.packet,loading:state.loading,error:state.error,refreshPacket,loadPacket}
    : {packet:null,loading:Boolean(scope),error:null,refreshPacket,loadPacket};
}
