import thresholds from "./bonus-verdict.json";

/**
 * Keep or kill for the bonus experiment (bonus-node ticket). Pure code over chart facts and thresholds that were
 * fixed before day 0: no model call, no human rating. Same facts in, same verdict out.
 */
export type Verdict = "KEEP" | "KILL" | "ONE MORE CYCLE" | "NO TEST" | "PENDING";

export type SkillScores = { day0?: number; day7?: number; day14?: number; day30?: number };

export type ChildExperimentFacts = {
  childId: string;
  taught: SkillScores;
  control: SkillScores;
  bonusesStarted: number;
  bonusesFinished: number;
  blockedSessions: number;
  costPerBonusUsd: number;
};

const finishRate = (facts: ChildExperimentFacts) => (facts.bonusesStarted === 0 ? 1 : facts.bonusesFinished / facts.bonusesStarted);

/** Checked from day 10: a bad run stops early instead of running a month. */
export function earlyStop(facts: ChildExperimentFacts): "KILL" | null {
  if (facts.blockedSessions > 0) return "KILL";
  if (facts.costPerBonusUsd > thresholds.killCostPerBonusUsdAbove) return "KILL";
  if (facts.bonusesStarted >= 2 && finishRate(facts) < thresholds.killFinishRateBelow) return "KILL";
  return null;
}

export function childVerdict(facts: ChildExperimentFacts): { verdict: Verdict; reasons: string[] } {
  const reasons: string[] = [];
  const stop = earlyStop(facts);
  if (stop) {
    if (facts.blockedSessions > 0) reasons.push(`blocked sessions: ${facts.blockedSessions}`);
    if (facts.costPerBonusUsd > thresholds.killCostPerBonusUsdAbove) reasons.push(`cost per bonus $${facts.costPerBonusUsd.toFixed(2)}`);
    if (facts.bonusesStarted >= 2 && finishRate(facts) < thresholds.killFinishRateBelow) reasons.push(`finish rate ${facts.bonusesFinished}/${facts.bonusesStarted}`);
    return { verdict: stop, reasons };
  }
  const { taught, control } = facts;
  if ((taught.day0 ?? 0) >= thresholds.noTestDay0AtLeast || (control.day0 ?? 0) >= thresholds.noTestDay0AtLeast) {
    return { verdict: "NO TEST", reasons: [`day-0 already strong: taught ${taught.day0}/10, control ${control.day0}/10`] };
  }
  if (taught.day0 === undefined || taught.day30 === undefined || control.day0 === undefined || control.day30 === undefined) {
    return { verdict: "PENDING", reasons: ["day-30 checks not in yet"] };
  }
  const taughtGain = taught.day30 - taught.day0;
  const controlGain = control.day30 - control.day0;
  const edge = taughtGain - controlGain;
  reasons.push(`taught ${taught.day0}->${taught.day30} (gain ${taughtGain}), control ${control.day0}->${control.day30} (gain ${controlGain}), edge ${edge}`);
  reasons.push(`finish ${facts.bonusesFinished}/${facts.bonusesStarted}, cost per bonus $${facts.costPerBonusUsd.toFixed(2)}`);
  if (edge <= 0) return { verdict: "KILL", reasons };
  const keep = taught.day30 >= thresholds.keepMinTaughtDay30
    && edge >= thresholds.keepMinGainOverControl
    && finishRate(facts) >= thresholds.keepMinFinishRate - 1e-9
    && facts.costPerBonusUsd <= thresholds.keepMaxCostPerBonusUsd;
  return { verdict: keep ? "KEEP" : "ONE MORE CYCLE", reasons };
}

export function featureVerdict(children: readonly Verdict[]): Verdict {
  if (children.includes("KILL")) return "KILL";
  if (children.includes("PENDING")) return "PENDING";
  if (children.length > 0 && children.every((v) => v === "KEEP")) return "KEEP";
  return "ONE MORE CYCLE";
}
