/**
 * Where her pet may be (owner, 2027-01-02): on top of any page, but never in the tutor world. From the prize road on,
 * that is a testing centre: nothing in it but her work. It also stays out of the 3D hallway (one 3D scene at a time),
 * off her farm (it is at home there) and away when her day is done.
 */
export function petMayShow(at: { tutorStage: string | null | undefined; hallway: boolean; farm: boolean; finished: boolean }): boolean {
  return (!at.tutorStage || at.tutorStage === "door") && !at.hallway && !at.farm && !at.finished;
}
