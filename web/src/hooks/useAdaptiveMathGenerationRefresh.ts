import { useCallback, useEffect, useRef, useState } from "react";

export type GenerationStatus = {
  updatedAt: string;
  phase: string;
  startedAt?: string;
  error?: string;
  nodes: Array<{ nodeId: string; status: string }>;
};

const GENERATION_WATCH_DELAYS_MS = [
  30_000,
  30_000,
  60_000,
  90_000,
  120_000,
  180_000,
  240_000,
  300_000,
  300_000,
] as const;
/** The server's published phases: a watch ends when it reads one. */
const PUBLISHED_PHASES: ReadonlySet<string> = new Set(["board_ready", "probe_ready", "successor_published"]);
const UNCHANGED_POLL_WINDOW_MS = 15 * 60_000;
/**
 * After the quick checks, the screen keeps checking once a minute and pauses only after three hours (BUGS.md S45,
 * 2026-11-20: a 17-minute build outlasted the old 15-minute stop and her ready board never appeared).
 */
const SLOW_POLL_MS = 60_000;
const SLOW_POLLS = Math.ceil((3 * 60 * 60_000) / SLOW_POLL_MS);

export function useAdaptiveMathGenerationRefresh(input: {
  childId: string | null;
  homeworkId: string | null | undefined;
  enabled: boolean;
  intervalMs?: number;
  onStatusChanged: (status: GenerationStatus) => unknown | Promise<unknown>;
  /** A published board still has an unbuilt activity: keep checking until it is built (BUGS.md S28). */
  keepPollingWhilePublished?: boolean;
  /**
   * A waiting screen depends on this watch: once started, it ends on the server's published status, not because a
   * newer board copy stopped asking (2026-12-01 robot: the answer was dropped and "Let's go!" never came).
   */
  holdUntilPublished?: boolean;
}) {
  const scope = `${input.childId ?? ""}:${input.homeworkId ?? ""}`;
  const [snapshot, setSnapshot] = useState<{
    scope:string;
    status:GenerationStatus|null;
    error:string|null;
    paused:boolean;
    checking:boolean;
    checkedAt:number|null;
  }>({scope,status:null,error:null,paused:false,checking:false,checkedAt:null});
  const checkRef = useRef<(() => void) | null>(null);
  const keepPolling = useRef(Boolean(input.keepPollingWhilePublished));
  keepPolling.current = Boolean(input.keepPollingWhilePublished);
  const checkNow = useCallback(() => checkRef.current?.(), []);
  const watchedScope = useRef<string | null>(null);
  const readPublished = snapshot.scope === scope && PUBLISHED_PHASES.has(snapshot.status?.phase ?? "");
  if (input.enabled) watchedScope.current = scope;
  else if (!input.holdUntilPublished || readPublished || watchedScope.current !== scope) watchedScope.current = null;
  const watching = watchedScope.current === scope;
  const heldForPublication = watching && !input.enabled;
  useEffect(() => {
    if (heldForPublication) console.log(" 🎮 [adaptive-math-status] [watch] [held-until-published]");
  }, [heldForPublication]);
  useEffect(() => {
    const childId = input.childId?.trim().toLowerCase() ?? "";
    const homeworkId = input.homeworkId?.trim() ?? "";
    if (!watching || !childId || !homeworkId) return;

    let cancelled = false;
    let pollCount = 0;
    // Bounded by time, not by count: a fast interval must survive a long unchanged
    // planning step (about 15 minutes) and still stop eventually.
    const fastPolls = input.intervalMs ? Math.max(10, Math.ceil(UNCHANGED_POLL_WINDOW_MS / input.intervalMs)) : 10;
    const maxUnchangedPolls = fastPolls + SLOW_POLLS;
    let lastUpdatedAt: string | null = null;
    let lastNodesKey: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    let controller: AbortController | null = null;
    let requestSequence = 0;
    setSnapshot({scope,status:null,error:null,paused:false,checking:false,checkedAt:null});

    const poll = async (manual = false): Promise<void> => {
      if (cancelled || pollCount >= maxUnchangedPolls) {
        if (!cancelled && pollCount >= maxUnchangedPolls) setSnapshot(prev=>({...prev,paused:true}));
        return;
      }
      const requestId = ++requestSequence;
      running = true;
      pollCount += 1;
      controller = new AbortController();
      const requestController = controller;
      let succeeded = false;
      if (manual) setSnapshot(prev=>({...prev,checking:true,error:null}));
      const deadline = setTimeout(() => requestController.abort(), 15_000);
      try {
        const response = await fetch(`/api/learning/${encodeURIComponent(childId)}/assignments/${encodeURIComponent(homeworkId)}/generation-status`, { signal: requestController.signal });
        if (!response.ok) throw new Error(`generation_status_${response.status}`);
        const status = await response.json() as GenerationStatus;
        if (cancelled || requestId !== requestSequence) return;
        setSnapshot(prev=>({scope,status,error:null,paused:false,checking:prev.checking,checkedAt:prev.checkedAt}));
        const nodesKey = JSON.stringify(status.nodes ?? []);
        const statusChanged = status.updatedAt !== lastUpdatedAt || nodesKey !== lastNodesKey;
        lastNodesKey = nodesKey;
        if (statusChanged) {
          if (await input.onStatusChanged(status) === null) throw new Error("generation_board_refresh_unavailable");
        }
        if (cancelled || requestId !== requestSequence) return;
        if (lastUpdatedAt !== null && statusChanged) pollCount = 0;
        lastUpdatedAt = status.updatedAt;
        succeeded = true;
        if (PUBLISHED_PHASES.has(status.phase) && !keepPolling.current) return;
      } catch (error: unknown) {
        if (cancelled || requestId !== requestSequence) return;
        console.warn(" 🎮 [adaptive-math-status] [poll] [unavailable]", error);
        if (!cancelled) setSnapshot(prev=>({...prev,error:"Progress is temporarily unavailable. Saved work is not lost."}));
      } finally {
        clearTimeout(deadline);
        if (controller === requestController) controller = null;
        if (requestId === requestSequence) {
          running = false;
          setSnapshot(prev=>({
            ...prev,
            checking:false,
            checkedAt:manual && succeeded ? Date.now() : prev.checkedAt,
          }));
        }
      }
      if (cancelled || requestId !== requestSequence) return;
      if (!cancelled && pollCount >= maxUnchangedPolls) {
        console.log(" 🎮 [adaptive-math-status] [poll] [bounded-exit]");
        setSnapshot(prev=>({...prev,paused:true}));
      } else if (!cancelled) {
        if (pollCount === fastPolls) console.log(" 🎮 [adaptive-math-status] [poll] [slowed] every=60s");
        const delayMs = pollCount >= fastPolls ? SLOW_POLL_MS
          : input.intervalMs ?? GENERATION_WATCH_DELAYS_MS[Math.min(Math.max(pollCount - 1, 0), GENERATION_WATCH_DELAYS_MS.length - 1)]!;
        timer = setTimeout(() => { void poll(false).catch(error=>console.error(" 🎮 [adaptive-math-status] [poll] [failed]",error)); }, delayMs);
      }
    };

    const check = () => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      pollCount = 0;
      if (running) {
        console.log(" 🎮 [adaptive-math-status] [manual-check] [replacing-stale-request]");
        controller?.abort();
      } else {
        console.log(" 🎮 [adaptive-math-status] [manual-check] [started]");
      }
      void poll(true).catch(error=>console.error(" 🎮 [adaptive-math-status] [poll] [failed]",error));
    };
    checkRef.current = check;
    void poll(false).catch(error=>console.error(" 🎮 [adaptive-math-status] [poll] [failed]",error));
    return () => {
      cancelled = true;
      requestSequence += 1;
      controller?.abort();
      if (checkRef.current === check) checkRef.current = null;
      if (timer) clearTimeout(timer);
    };
  }, [scope, input.childId, watching, input.homeworkId, input.intervalMs, input.onStatusChanged]);
  return { ...(snapshot.scope === scope ? snapshot : {status:null,error:null,paused:false,checking:false,checkedAt:null}), checkNow };
}
