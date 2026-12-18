/**
 * The store's silent cashier (epic subtask 3): a different one each visit, behind her counter. She never speaks (one
 * voice at a time: the child's companion is the only one who converses); she waves when the child walks in and bows
 * at a sale. She stays invisible until her idle pose plays, and is left out if it never does: a T-pose never shows.
 */
import { useEffect, useRef, useState } from "react";
import { COMPANION_MANIFEST } from "../../companion/companions.generated";
import { CashierStage } from "./CashierStage";
import type { CashierCue, CashierId } from "./cashierRoster";

const log = (action: string, result: string, detail = "") => console.log(` 🎮 [closet-cashier] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);
/** How long her idle may take to start before she is left out of this visit. */
export const CASHIER_POSE_TIMEOUT_MS = 8000;
const POSE_POLL_MS = 100;

export function Cashier({ id, cue }: { id: CashierId; cue: CashierCue | null }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<CashierStage | null>(null);
  const [state, setState] = useState<"loading" | "posed" | "left-out">("loading");

  useEffect(() => {
    if (!mountRef.current) return;
    let stage: CashierStage;
    try {
      stage = new CashierStage(mountRef.current);
    } catch (error: unknown) {
      // No 3D on this machine (no WebGL): she is left out of this visit, after this effect.
      log("stage", "failed", `cashier=${id} error=${String(error)}`);
      queueMicrotask(() => setState("left-out"));
      return;
    }
    stageRef.current = stage;
    const entry = COMPANION_MANIFEST.find((row) => row.id === id);
    if (!entry) {
      log("load", "failed", `cashier=${id} reason=not-in-manifest`);
      queueMicrotask(() => setState("left-out"));
      return () => stage.dispose();
    }
    let poll = 0;
    const started = performance.now();
    stage.show(entry)
      .then((result) => {
        if (result === "stale") return;
        // Bounded wait for her idle: shown once posed, left out at the timeout (proven exit).
        poll = window.setInterval(() => {
          if (stage.isPosed()) {
            window.clearInterval(poll);
            setState("posed");
            log("pose", "ready", `cashier=${id} ms=${Math.round(performance.now() - started)}`);
          } else if (performance.now() - started > CASHIER_POSE_TIMEOUT_MS) {
            window.clearInterval(poll);
            setState("left-out");
            log("pose", "left-out", `cashier=${id} reason=idle-never-played ms=${CASHIER_POSE_TIMEOUT_MS}`);
          }
        }, POSE_POLL_MS);
      })
      .catch((error: unknown) => {
        setState("left-out");
        log("load", "failed", `cashier=${id} error=${String(error)}`);
      });
    return () => {
      window.clearInterval(poll);
      stage.dispose();
      stageRef.current = null;
    };
  }, [id]);

  useEffect(() => {
    if (!cue || state !== "posed") return;
    const played = stageRef.current?.playMove(cue.move) ?? false;
    log("move", played ? "played" : "skipped", `move=${cue.move}`);
  }, [cue, state]);

  if (state === "left-out") return null;
  return <div ref={mountRef} className="cs-cashier-mount" data-testid="cashier" data-state={state} style={{ visibility: state === "posed" ? "visible" : "hidden" }} />;
}
