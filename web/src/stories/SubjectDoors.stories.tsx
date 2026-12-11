import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";
import { SubjectHallway, type HallwayArch } from "../components/SubjectDoors/SubjectHallway";
import type { DoorDomain } from "../components/SubjectDoors/subjectDoorArt";
import { companionForChild } from "../storybook/companionForChild";

type Args = { child: "ila" | "reina"; subjects: "spelling+math" | "spelling+math building" | "all four"; stars: "none" | "earning" | "all gold" };

/** Her arches (the Planner's goal today, her own right answers today): none, mid-day, or every goal full. */
const ARCHES = (doors: SubjectDoor[], stars: Args["stars"]): HallwayArch[] => stars === "none" ? [] : doors.map((door, k) =>
  ({ domain: door.domain, goal: 3 + k, reps: stars === "all gold" ? 3 + k : 1 + k, seen: 0 }));

const DOORS: Record<Args["subjects"], SubjectDoor[]> = {
  "spelling+math": [
    { domain: "spelling", ready: true, building: false, testDate: "2026-12-04", current: true },
    { domain: "math", ready: true, building: false, testDate: "2026-12-05", current: false },
  ],
  "spelling+math building": [
    { domain: "spelling", ready: true, building: false, testDate: "2026-12-04", current: true },
    { domain: "math", ready: false, building: true, testDate: null, current: false },
  ],
  "all four": (["spelling", "reading", "math", "science"] as const).map((domain) => ({ domain, ready: true, building: false, testDate: null, current: domain === "spelling" })),
};

function Hallway({ child, subjects, stars }: Args) {
  const { companion, companionName } = companionForChild(child);
  const doors = DOORS[subjects];
  const [opening, setOpening] = useState<{ domain: DoorDomain; nonce: number } | null>(null);
  const [refused, setRefused] = useState<{ domain: DoorDomain; nonce: number } | null>(null);
  const [opened, setOpened] = useState<DoorDomain | null>(null);
  const arches = ARCHES(doors, stars);
  const [finale, setFinale] = useState(false);
  if (opened) {
    return (
      <button type="button" onClick={() => { setOpened(null); setOpening(null); }} style={{ position: "fixed", inset: 0, border: 0, background: "#1f6f8b", color: "#fff", font: "800 32px system-ui" }}>
        {opened} board (tap to go back)
      </button>
    );
  }
  return (
    <SubjectHallway
      key={`${subjects}:${stars}`}
      doors={doors}
      arches={arches}
      grand={arches.length ? { gems: arches.map((arch) => arch.domain), open: finale, finale } : null}
      onArchesSettled={() => { if (stars === "all gold") setFinale(true); }}
      companion={{ name: companionName, vrmUrl: companion.vrmUrl ?? null }}
      opening={opening}
      refused={refused}
      returningFrom={null}
      onDoorTap={(domain) => {
        const door = doors.find((candidate) => candidate.domain === domain);
        if (door?.ready) setOpening({ domain, nonce: Date.now() });
        else setRefused({ domain, nonce: Date.now() });
      }}
      onOpened={setOpened}
      minFps={0}
      onRenderer={(renderer, fps, level) => console.log(` 🎮 [subject-door] [story] renderer=${renderer} fps=${fps} level=${level}`)}
    />
  );
}

const meta: Meta<Args> = {
  title: "Kiosk/Subject Doors",
  parameters: { layout: "fullscreen", docs: { description: { component: "Her subject doors (owner, 2026-12-01): one picture door per subject she has; a ready door opens outward and the camera flies through; a building door shimmers and stays shut. Below 40 fps the same screen is flat picture doors." } } },
  args: { child: "ila", subjects: "spelling+math", stars: "none" },
  argTypes: { child: { control: "inline-radio", options: ["ila", "reina"] }, subjects: { control: "inline-radio", options: Object.keys(DOORS) }, stars: { control: "inline-radio", options: ["none", "earning", "all gold"] } },
  render: (args) => <Hallway {...args} />,
};
export default meta;

export const KidAWithCompanion: StoryObj<Args> = {};
export const KidBWithCompanion: StoryObj<Args> = { args: { child: "reina" } };
export const MathStillBuilding: StoryObj<Args> = { args: { subjects: "spelling+math building" } };
export const AllFourSubjects: StoryObj<Args> = { args: { subjects: "all four" } };
export const StarsEarning: StoryObj<Args> = { args: { stars: "earning" } };
/** Every goal full: the doors turn gold, the gems light and the grand door opens onto the surprise room. */
export const SurpriseRoom: StoryObj<Args> = { args: { stars: "all gold", subjects: "all four" } };

