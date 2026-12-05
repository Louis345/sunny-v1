import { tool } from "ai";
import { z } from "zod";
import type { HomeworkDomain } from "../context/schemas/learningProfile";
import { HOMEWORK_DOMAINS } from "../engine/homeworkLanes";
import type { ScreenReport } from "./screenReport";
import { openSubjectDoor, type SubjectDoorResult } from "./subjectDoors";

/** What the door tool needs from the live session; nothing else leaks in. */
export type SubjectDoorHost = {
  childId: () => string;
  /** The kiosk's report of her screen: a door is reachable only from the hallway or a board showing its home door. */
  screen: () => ScreenReport | null;
  /** What she last said, saved with a voice opening. */
  childWords: () => string;
  /** The door opened: the kiosk plays the opening and loads that board. */
  opened: (result: Extract<SubjectDoorResult, { ok: true }>, words: string) => void;
  record: (action: string, fields: Record<string, unknown>) => void;
};

/** Her companion decides from what she says; code only opens the door through the same rule as a tap. */
export function createSubjectDoorTools(host: SubjectDoorHost) {
  const screen = host.screen();
  if (screen?.screen !== "hallway" && !(screen?.screen === "board" && screen.homeDoor)) return {};
  return { openSubjectDoor: tool({
    description: "Opens one of her subject doors, so that subject's board is the one on her screen. The result is ok, or the reason that door cannot open now.",
    inputSchema: z.object({ subject: z.enum(HOMEWORK_DOMAINS as unknown as [HomeworkDomain, ...HomeworkDomain[]]) }),
    execute: async ({ subject }) => {
      const words = host.childWords();
      const result = openSubjectDoor(host.childId(), subject, { via: "voice", words });
      host.record("voice-request", { domain: subject, ok: result.ok, ...(result.ok ? {} : { reason: result.reason }), words });
      if (result.ok) host.opened(result, words);
      return result;
    },
  }) };
}
