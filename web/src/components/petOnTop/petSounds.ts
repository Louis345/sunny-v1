import { playSynth } from "../../utils/gameSfx";
import { petVoice } from "../../games/petBody";

/** Her companion's whistle for a pet, in plain tones: two rising notes, and a longer, stronger one for the big whale. */
export function playWhistle(petId: string): void {
  const big = petId === "starwhal";
  playSynth("pet-whistle", (context, out) => {
    const start = context.currentTime + 0.02, tone = context.createOscillator(), loud = context.createGain(), wobble = context.createOscillator(), depth = context.createGain();
    const notes = big ? [[0, 1500], [0.16, 2300], [0.3, 2250], [0.34, 1500], [0.5, 2750], [1, 2650], [1.25, 1900]] : [[0, 1350], [0.2, 2050], [0.38, 2000], [0.42, 1500], [0.62, 2400], [0.85, 2350]];
    notes.forEach(([at, hz], i) => (i ? tone.frequency.exponentialRampToValueAtTime(hz, start + at) : tone.frequency.setValueAtTime(hz, start)));
    const end = notes[notes.length - 1][0], breath = notes[3][0], top = big ? 0.16 : 0.12;
    loud.gain.setValueAtTime(0.0001, start); loud.gain.exponentialRampToValueAtTime(top, start + 0.05); loud.gain.setValueAtTime(top, start + notes[2][0]);
    loud.gain.exponentialRampToValueAtTime(0.02, start + breath); loud.gain.exponentialRampToValueAtTime(top, start + breath + 0.08); loud.gain.exponentialRampToValueAtTime(0.0001, start + end + 0.1);
    wobble.frequency.value = 6; depth.gain.value = 14; wobble.connect(depth); depth.connect(tone.detune); tone.connect(loud); loud.connect(out);
    for (const node of [tone, wobble]) { node.start(start); node.stop(start + end + 0.15); }
  });
}

/** The pet's own voice, the same one it has on her farm. */
export function playPetVoice(petId: string, mood: "hello" | "bye"): void {
  playSynth(`pet-voice:${petId}`, (context, out) => {
    const soft = context.createGain(); soft.gain.value = 0.35; soft.connect(out);
    petVoice(petId)(context, soft, context.currentTime + 0.01, mood === "hello" ? 1.15 : 0.85);
  });
}
