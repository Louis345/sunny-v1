/**
 * SANDBOX ONLY. The store's cashier: a second 3D character standing behind the counter.
 * She never speaks (one voice at a time: the child's companion is the only one who converses); she greets,
 * bows when something is bought, and otherwise stands at the counter.
 */
import { useEffect, useRef } from "react";
import { COMPANION_MANIFEST } from "../companion/companions.generated";
import { ClosetStage } from "./ClosetStage";

import type { CashierCue, CashierId } from "./cashierRoster";

const log = (action: string, result: string, detail = "") => console.log(` 🎮 [closet-cashier] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

export function Cashier({ id, cue, active }: { id: CashierId; cue: CashierCue | null; active: boolean }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<ClosetStage | null>(null);

  useEffect(() => {
    if (!mountRef.current) return;
    const stage = new ClosetStage(mountRef.current, "waist-up");
    stageRef.current = stage;
    return () => {
      stage.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    const entry = COMPANION_MANIFEST.find((row) => row.id === id);
    if (!entry || !stageRef.current) {
      log("load", "failed", `cashier=${id} reason=${entry ? "no-stage" : "not-in-manifest"}`);
      return;
    }
    stageRef.current
      .show(entry, { accessoryId: "none", outfitId: "none" }, true)
      .then((result) => log("load", result, `cashier=${id}`))
      .catch((error: unknown) => log("load", "failed", `cashier=${id} error=${String(error)}`));
  }, [id]);

  useEffect(() => {
    if (!cue || !active) return;
    stageRef.current?.playAnimation(cue.move);
    log("move", "asked", `move=${cue.move}`);
  }, [cue, active]);

  return <div ref={mountRef} className="cs-cashier-mount" />;
}
