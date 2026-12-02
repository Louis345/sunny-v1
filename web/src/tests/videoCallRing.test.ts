import { describe, expect, it, vi } from "vitest";
import { answerRingingCall } from "../lib/videoCallRing";

// Owner 12/1 (Ila's FaceTime): "the phone kept ringing" in the dressing room until she closed it. Opening the store
// during the ring turns hands-free off, and the answer step returned early before it stopped the ringtone, so the
// ring looped. The call trace showed call_started then nothing; no test ever opened the store while it rang.
describe("answering a ringing call", () => {
  it("always stops the ringtone, and answers only while hands-free is on", () => {
    const stopRingtone = vi.fn(), answer = vi.fn();
    answerRingingCall({ handsFree: false, stopRingtone, answer });
    expect(stopRingtone).toHaveBeenCalledTimes(1);
    expect(answer).not.toHaveBeenCalled();
    answerRingingCall({ handsFree: true, stopRingtone, answer });
    expect(stopRingtone).toHaveBeenCalledTimes(2);
    expect(answer).toHaveBeenCalledTimes(1);
  });
});
