/**
 * The moment a ringing FaceTime call is answered. The ring always stops first: on 12/1 opening the store during the
 * ring turned hands-free off, the answer step returned early, and the phone kept ringing until she closed it.
 */
export function answerRingingCall(input: { handsFree: boolean; stopRingtone: () => void; answer: () => void }): void {
  input.stopRingtone();
  if (!input.handsFree) return;
  input.answer();
}
