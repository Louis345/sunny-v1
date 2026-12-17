import path from "path";
import { resolveChildContextDir } from "./contextRoot";
import { shouldLoadPersistedHistory } from "./runtimeMode";
import {
  readPersistedTodaysPlan,
  type PsychologistStructuredOutput,
} from "../agents/psychologist/today-plan";
import { buildCarePlanSection } from "../agents/prompts/buildCarePlanSection";

/** @deprecated Prefer buildCarePlanSection; childDisplayName ignored. */
export function formatTodaysPlanInjection(
  plan: PsychologistStructuredOutput,
  _childDisplayName?: string,
): string {
  return buildCarePlanSection(plan);
}

/**
 * Suffix to append to companion / session system prompts when a persisted plan exists.
 */
export function getTodaysPlanInjectionSuffix(
  childName: "Ila" | "Reina" | "creator",
  planFilePath?: string,
): string {
  if (childName === "creator") {
    return "";
  }
  if (!planFilePath && !shouldLoadPersistedHistory()) {
    return "";
  }
  const plan = readPersistedTodaysPlan(childName, planFilePath);
  if (!plan) return "";
  return buildCarePlanSection(plan);
}

/**
 * Her persisted today plan (words, observation, one psychologist note) for lookUp tutor_plan (Part 6): read on demand,
 * no longer appended to every turn's system prompt. Empty when there is none or history is not loaded.
 */
export function todaysPlanSectionForChild(childId: string, opts: { rootDir?: string } = {}): string {
  if (!shouldLoadPersistedHistory()) return "";
  try {
    // The name is unused when a path is given; the path comes from her id.
    const plan = readPersistedTodaysPlan("creator", path.resolve(resolveChildContextDir(childId, opts), "todays_plan.json"));
    return plan ? buildCarePlanSection(plan) : "";
  } catch (error) {
    console.warn(` 🎮 [companion] [todays-plan] [unavailable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return "";
  }
}

export function appendPlanSuffixToSessionPrompt(
  prompt: string,
  suffix: string,
): string {
  if (!suffix.trim()) return prompt;
  return `${prompt}\n\n${suffix}`;
}
