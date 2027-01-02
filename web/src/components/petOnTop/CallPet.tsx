import { useCallback, useEffect, useState } from "react";
import { fetchCreatures, sendDenAction, type CreatureSnapshot } from "../../utils/creatureApi";
import { PetOnTop } from "../PetOnTop";

/** Her pet on FaceTime: the same pet and the same record as on her board (2027-01-02). petCall is her companion's newest pet command. */
export function CallPet({ childId, petCall, calm }: { childId: string; petCall: { at: number; bring: boolean } | null; calm: boolean }) {
  const [creatures, setCreatures] = useState<CreatureSnapshot | null>(null);
  const refresh = useCallback(() => {
    fetchCreatures(childId).then((next) => { if (next) setCreatures(next); }).catch((error: unknown) => console.error(" 🎮 [pet-on-top] [call] [creatures-failed]", error));
  }, [childId]);
  useEffect(refresh, [refresh, petCall?.at]);
  const act = (action: Parameters<typeof sendDenAction>[1]) => void sendDenAction(childId, action).then(refresh).catch((error: unknown) => console.error(" 🎮 [pet-on-top] [call] [act-failed]", error));
  if (!creatures) return null;
  return <PetOnTop pets={creatures.farm?.pets ?? []} out={creatures.den.sidekickId} whistledAt={petCall?.bring ? petCall.at : 0} calm={calm} cheerKey={0} companionSize={0} whistleLeft={144 /* beside the call clock */}
    onCall={(creatureId) => act({ action: "recall", creatureId })} onHome={() => act({ action: "dismiss" })} />;
}
