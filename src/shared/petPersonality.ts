/**
 * Every kind of pet has its own nature (owner, 2027-01-02: "each animal has their own personality, like dogs; some like
 * to be cuddled"). One table: how it gets about, how lively it is, what it does when she taps it, and the same thing in
 * words for her companion, so what she hears about her pet is what she sees.
 */
export type PetGait = "hop" | "trot" | "waddle" | "fly" | "swim";
export type PetTrick = "cuddle" | "hide" | "doze" | "bounce" | "race" | "boo" | "loop" | "twirl";
export interface PetPersonality {
  gait: PetGait;
  tap: PetTrick;
  /** 0 = mostly rests, 1 = always off somewhere. */
  energy: number;
  nature: string;
}

export const PET_PERSONALITY: Readonly<Record<string, PetPersonality>> = {
  lumipuff: { gait: "hop", tap: "cuddle", energy: 0.5, nature: "A cuddler: when she taps it, it leans in to be petted." },
  dewbun: { gait: "hop", tap: "hide", energy: 0.3, nature: "Shy: when she taps it, it ducks out of sight and then peeks out again." },
  glowmoth: { gait: "fly", tap: "doze", energy: 0.15, nature: "A sleepyhead: when she taps it, it yawns, curls up and drifts off." },
  emberleaf: { gait: "waddle", tap: "bounce", energy: 0.7, nature: "A bouncer: when she taps it, it jumps up and down for more." },
  frostkit: { gait: "trot", tap: "race", energy: 0.9, nature: "Brave and fast: when she taps it, it races off and back to show her." },
  pumpkit: { gait: "waddle", tap: "boo", energy: 0.6, nature: "A joker: when she taps it, it vanishes and pops back to surprise her." },
  starwhal: { gait: "swim", tap: "loop", energy: 0.4, nature: "Calm and grand: when she taps it, it swims one slow loop in the air." },
  prismane: { gait: "trot", tap: "twirl", energy: 0.35, nature: "Graceful: when she taps it, it bows and twirls." },
};
