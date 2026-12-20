import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { barSections, type SubjectDoor } from "../../../src/shared/subjectDoor";
import { SubjectHallway, TestBar } from "../components/SubjectDoors/SubjectHallway";
import type { DoorDomain } from "../components/SubjectDoors/subjectDoorArt";
import type { AdventureBoardJson } from "../../../src/shared/adventureBoardJson";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import { AdventureBoard } from "../components/AdventureBoard";
import { SubjectDoorsGate } from "../components/SubjectDoors/SubjectDoorsGate";
import { kidBCurrentHomeworkBoard } from "../storybook/adventureBoardFixtures";
import { companionForChild } from "../storybook/companionForChild";

type Args = { child: "ila" | "reina"; subjects: "spelling+math" | "spelling+math building" | "all four"; bar: "none" | "filling" | "full" };

/** Her one bar to the tests (REPS-01): no plans, part-way, or every section full (invented numbers). */
const WITH_BAR = (doors: SubjectDoor[], bar: Args["bar"]): SubjectDoor[] => bar === "none" ? doors : doors.map((door, k) =>
  ({ ...door, testPlan: { testDate: "2030-04-09", repsToPass: 10 + 10 * k, reps: bar === "full" ? 10 + 10 * k : 3 + 6 * k } }));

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

function Hallway({ child, subjects, bar }: Args) {
  const { companion, companionName } = companionForChild(child);
  const doors = WITH_BAR(DOORS[subjects], bar);
  const sections = barSections(doors);
  const [opening, setOpening] = useState<{ domain: DoorDomain; nonce: number } | null>(null);
  const [refused, setRefused] = useState<{ domain: DoorDomain; nonce: number } | null>(null);
  const [opened, setOpened] = useState<DoorDomain | null>(null);
  const [finale, setFinale] = useState(false);
  if (opened) {
    return (
      <button type="button" onClick={() => { setOpened(null); setOpening(null); }} style={{ position: "fixed", inset: 0, border: 0, background: "#1f6f8b", color: "#fff", font: "800 32px system-ui" }}>
        {opened} board (tap to go back)
      </button>
    );
  }
  return (
    <>
    <SubjectHallway
      key={`${subjects}:${bar}`}
      doors={doors}
      grand={sections.length ? { gems: sections.map((row) => row.domain), full: sections.filter((row) => row.full).map((row) => row.domain), open: finale, finale } : null}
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
      onRenderer={(renderer, fps, level) => { console.log(` 🎮 [subject-door] [story] renderer=${renderer} fps=${fps} level=${level}`); if (bar === "full") setFinale(true); }}
    />
    <TestBar childId="story-child" sections={sections} />
    </>
  );
}

const meta: Meta<Args> = {
  title: "Kiosk/Subject Doors",
  parameters: { layout: "fullscreen", docs: { description: { component: "Her subject doors (owner, 2026-12-01): one picture door per subject she has; a ready door opens outward and the camera flies through; a building door shimmers and stays shut. Below 40 fps the same screen is flat picture doors." } } },
  args: { child: "ila", subjects: "spelling+math", bar: "none" },
  argTypes: { child: { control: "inline-radio", options: ["ila", "reina"] }, subjects: { control: "inline-radio", options: Object.keys(DOORS) }, bar: { control: "inline-radio", options: ["none", "filling", "full"] } },
  render: (args) => <Hallway {...args} />,
};
export default meta;

export const KidAWithCompanion: StoryObj<Args> = {};
export const KidBWithCompanion: StoryObj<Args> = { args: { child: "reina" } };
export const MathStillBuilding: StoryObj<Args> = { args: { subjects: "spelling+math building" } };
export const AllFourSubjects: StoryObj<Args> = { args: { subjects: "all four" } };
export const BarFilling: StoryObj<Args> = { args: { bar: "filling" } };
/** Every section full: the gems light and the grand door opens onto the surprise room. */
export const SurpriseRoom: StoryObj<Args> = { args: { bar: "full", subjects: "all four" } };


type TripArgs = Args & { board: "ready" | "late" | "no picture" | "waiting screen" | "fetch fails"; companionOn: boolean };
/** The whole trip with the real gate and the real board: tap a door, go through, the board arrives; the house goes home. */
function Trip({ child, subjects, bar, board, companionOn }: TripArgs) {
  const { companion, companionName } = companionForChild(child);
  const picture = { ...kidBCurrentHomeworkBoard, theme: { ...kidBCurrentHomeworkBoard.theme,
    background: { type: "image" as const, value: board === "no picture" ? "/not-there.jpeg" : "/generated/adventure-board-demo/silent-letter-world.jpeg" } } };
  const [shown, setShown] = useState<AdventureBoardJson>(picture);
  // The server's answer to a tapped door, played here: every ready door opens.
  useState(() => {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => (String(input).endsWith("/subject") ? new Promise((resolve) => setTimeout(() => resolve(Response.json({ ok: true })), 120)) : real(input, init));
  });
  return (
    <SubjectDoorsGate childId="story-child" subjects={WITH_BAR(DOORS[subjects], bar)} inGame={false} waiting={false} completedStops={0} sendEvent={() => {}}
      companion={companionOn ? { name: companionName, vrmUrl: companion.vrmUrl ?? null } : null} board={shown}
      arrivalKind={() => (board === "waiting screen" ? "waiting" : "board")}
      loadPacket={() => new Promise((resolve) => setTimeout(() => resolve(board === "fetch fails" ? null
        : { packet: { activeSessionPlan: { adventureBoard: picture } } as unknown as ChildExperiencePacket, apply: () => setShown(picture) }), board === "late" ? 6000 : 250))}>
      {board === "waiting screen" ? <div style={{ position: "fixed", inset: 0, background: "#241a45" }} />
        : <div style={{ width: "100vw", height: "100vh", position: "relative", overflow: "hidden" }}><AdventureBoard board={shown} /></div>}
    </SubjectDoorsGate>
  );
}
export const TripToBoard: StoryObj<TripArgs> = {
  args: { board: "ready", companionOn: true, bar: "filling" },
  argTypes: { board: { control: "inline-radio", options: ["ready", "late", "no picture", "waiting screen", "fetch fails"] } },
  render: (args) => <Trip key={JSON.stringify(args)} {...args} />,
};
