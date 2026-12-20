import { describe, expect, it, vi } from "vitest";
import { ELLI, MATILDA, type CompanionConfig } from "../companions/loader";
import { SessionManager } from "./session-manager";

/**
 * Companion swap plan, step 2: what the session does for a math problem or a spelling word on the canvas belongs to
 * what is on the canvas, never to which companion is with her. Otherwise changing her companion would change how
 * Sunny teaches (one companion tracked the spelling word, the other spoke the math problem).
 */
type Harness = { companion: CompanionConfig; childName: string; activeWord: string | null; lastCanvasWasMath: boolean;
  turnSM: { setCanonicalProblem: ReturnType<typeof vi.fn> }; applyCompanionCanvasSurfaceSync: SessionManager["applyCompanionCanvasSurfaceSync"] };

function sessionWith(companion: CompanionConfig): Harness {
  const session = Object.create(SessionManager.prototype) as Harness;
  session.companion = companion; session.childName = "creator"; session.activeWord = null; session.lastCanvasWasMath = false;
  session.turnSM = { setCanonicalProblem: vi.fn() };
  return session;
}

describe("teaching follows what is on the canvas, not the companion", () => {
  for (const companion of [ELLI, MATILDA]) {
    it(`${companion.name}: a math problem on the canvas is spoken by the server`, () => {
      const session = sessionWith(companion);
      session.applyCompanionCanvasSurfaceSync({ mode: "teaching", content: "3 + 4" });
      expect(session.turnSM.setCanonicalProblem).toHaveBeenLastCalledWith(expect.stringMatching(/\S/));
    });

    it(`${companion.name}: a word on the teaching canvas becomes the active word`, () => {
      const session = sessionWith(companion);
      session.applyCompanionCanvasSurfaceSync({ mode: "teaching", content: "planet" });
      expect(session.activeWord).toBe("planet");
      expect(session.turnSM.setCanonicalProblem).toHaveBeenLastCalledWith(null);
    });

    it(`${companion.name}: a spelling canvas sets the active word, and any other canvas clears it`, () => {
      const session = sessionWith(companion);
      session.applyCompanionCanvasSurfaceSync({ mode: "spelling", spellingWord: "garden" });
      expect(session.activeWord).toBe("garden");
      session.applyCompanionCanvasSurfaceSync({ mode: "place_value", content: "" });
      expect(session.activeWord).toBeNull();
    });
  }

  it("a companion carries no teaching settings", () => {
    for (const companion of [ELLI, MATILDA]) {
      expect("tracksActiveWord" in companion).toBe(false);
      expect("usesCanonicalMathProblem" in companion).toBe(false);
    }
  });
});
