import type { ReactNode } from "react";
import { WayBack } from "./WayBack";

export interface FlowGameOverlayProps {
  children: ReactNode;
  onBack: () => void;
  backLabel?: string;
  completionNavigation?: { completed: boolean; ownsBack: boolean };
  zIndexClassName?: string;
}

export function FlowGameOverlay({
  children,
  onBack,
  backLabel = "Back to diag",
  completionNavigation,
  zIndexClassName = "z-[100]",
}: FlowGameOverlayProps) {
  return (
    <div
      className={`fixed inset-0 ${zIndexClassName}`}
      style={{ pointerEvents: "auto" }}
    >
      {children}
      {(!completionNavigation || (!completionNavigation.completed && !completionNavigation.ownsBack)) && <WayBack label={backLabel} onBack={onBack} testId="flow-game-back" />}
    </div>
  );
}
