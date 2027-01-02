import type { Express, Request, Response } from "express";
import { purchaseWithCoins } from "../engine/companionCareEngine";
import { dismissPlanSidekick, recallPlanSidekick, denStateOf } from "../engine/creatureCareEngine";
import { chooseDreamPet, farmDay, farmView, feedFarmPet, placeFarmBook, recordFarmWork, sawPetLeave } from "../engine/petFarmEngine";
import type { CompanionCarePlan } from "../shared/companionCareTypes";
import { isFarmFood, type PetFarmView } from "../shared/petFarmRules";
import { familyDay } from "../utils/familyCalendar";
import { savePlanFor } from "./creatureCare";
import { enterFarm, farmClosedBy, insideFarm } from "./farmGate";

/**
 * Her pet farm on the server (owner, 2026-12-27). The farm screen draws only what these answers say; the companion plan
 * is the one record. Reward and play: nothing here writes learning evidence.
 */

/** Work behind a tutor door is one book a day from each door, so a long run of easy sets cannot buy a pet. Never blocks her lesson. */
export function recordTutorWorkForFarm(childId: string, door: "math" | "spelling" | "japanese", now: Date = new Date()): void {
  try {
    const workId = `tutor:${door}:${familyDay(now)}`;
    let added = false;
    savePlanFor(childId, (plan) => { const next = recordFarmWork(plan, workId); added = next !== plan; return next; });
    console.log(` 🎮 [pet-farm] [book] [${added ? "earned" : "already-counted"}] child=${childId} work=${workId}`);
  } catch (error) {
    console.error(` 🎮 [pet-farm] [book] [failed] child=${childId} door=${door}`, error);
  }
}

type FarmAnswer = { ok: boolean; reason?: string; view: PetFarmView; book?: { kind: string; petId?: string; books?: number } };

/** One thing she did on her farm. A refusal changes nothing and says why. */
export function farmAction(childId: string, body: Record<string, unknown>, roll: () => number = Math.random): FarmAnswer | null {
  const petId = typeof body.petId === "string" ? body.petId : "", foodId = body.foodId;
  let reason: string | undefined, book: FarmAnswer["book"];
  const refuse = (why: string) => { reason = why; return null; };
  const run: Record<string, (plan: CompanionCarePlan) => CompanionCarePlan | null> = {
    dream: (plan) => chooseDreamPet(plan, petId) ?? refuse("not_in_shop"),
    book: (plan) => {
      const { plan: next, ...landed } = placeFarmBook(plan, roll);
      book = landed;
      return next;
    },
    feed: (plan) => {
      if (!isFarmFood(foodId)) return refuse("unknown_food");
      const fed = feedFarmPet(plan, petId, foodId);
      return fed.ok ? fed.plan : refuse(fed.reason);
    },
    buy: (plan) => {
      const receiptId = typeof body.receiptId === "string" ? body.receiptId.slice(0, 80) : "";
      if (!receiptId || !isFarmFood(foodId)) return refuse("unknown_food");
      const paid = purchaseWithCoins(plan, { receiptId, offer: { kind: "pet_food", foodId }, nowIso: new Date().toISOString() });
      return paid.ok ? paid.plan : refuse(paid.reason);
    },
    along: (plan) => {
      const next = recallPlanSidekick(plan, petId);
      return denStateOf(next).sidekickId === petId ? next : refuse("not_ready_to_come");
    },
    bye: (plan) => sawPetLeave(plan, petId),
    stay: (plan) => dismissPlanSidekick(plan),
  };
  const action = typeof body.action === "string" && Object.prototype.hasOwnProperty.call(run, body.action) ? body.action : null;
  if (!action) return null;
  const plan = savePlanFor(childId, run[action]);
  console.log(` 🎮 [pet-farm] [${action}] [${reason ? "refused" : "done"}] child=${childId}${petId ? ` pet=${petId}` : ""}${isFarmFood(foodId) ? ` food=${foodId}` : ""}${book ? ` result=${book.kind}${book.petId ? ` book-pet=${book.petId} books=${book.books}` : ""}` : ""}${reason ? ` reason=${reason}` : ""}`);
  return { ok: !reason, ...(reason ? { reason } : {}), ...(book ? { book } : {}), view: farmView(plan) };
}

const childOf = (req: Request) => { const id = String(req.params.childId ?? "").trim().toLowerCase(); return /^[a-z0-9-]{1,40}$/.test(id) ? id : null; };

export function registerPetFarmRoutes(app: Express): void {
  const at = (route: string, run: (childId: string, req: Request, res: Response) => unknown) => app.post(`/api/pet-farm/:childId${route}`, (req: Request, res: Response) => {
    const childId = childOf(req);
    if (!childId) return res.status(400).json({ ok: false, error: "bad_child" });
    try {
      const closedBy = insideFarm(childId) ? [] : farmClosedBy(childId);
      if (closedBy.length) {
        console.log(` 🎮 [pet-farm] [${route}] [refused] child=${childId} reason=tutor_door_lit lit=${closedBy.join(",")}`);
        return res.status(423).json({ ok: false, reason: "tutor_door_lit", closedBy });
      }
      return run(childId, req, res);
    }
    catch (error) { console.error(` 🎮 [pet-farm] [${route}] [failed] child=${childId}`, error); return res.status(500).json({ ok: false, error: "pet_farm_failed" }); }
  });
  at("/open", (childId, _req, res) => {
    const view = farmView(savePlanFor(childId, (plan) => farmDay(plan, familyDay(new Date()))));
    enterFarm(childId);
    console.log(` 🎮 [pet-farm] [opened] child=${childId} pets=${view.pets.length} gone=${view.pets.filter((pet) => pet.gone).length} books-waiting=${view.waitingBooks} dream=${view.dreamId ?? "none"} coins=${view.coins}`);
    return res.json({ ok: true, view });
  });
  at("/act", (childId, req, res) => {
    const answer = farmAction(childId, (req.body ?? {}) as Record<string, unknown>);
    return answer ? res.json(answer) : res.status(400).json({ ok: false, error: "pet_farm_request_invalid" });
  });
}
