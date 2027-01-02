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
  lumipuff: { gait: "hop", tap: "cuddle", energy: 0.5, nature: "Cuddly." },
  dewbun: { gait: "hop", tap: "hide", energy: 0.3, nature: "Shy, hides." },
  glowmoth: { gait: "fly", tap: "doze", energy: 0.15, nature: "Sleepy." },
  emberleaf: { gait: "waddle", tap: "bounce", energy: 0.7, nature: "Bouncy." },
  frostkit: { gait: "trot", tap: "race", energy: 0.9, nature: "Fast, brave." },
  pumpkit: { gait: "waddle", tap: "boo", energy: 0.6, nature: "A joker." },
  starwhal: { gait: "swim", tap: "loop", energy: 0.4, nature: "Calm." },
  prismane: { gait: "trot", tap: "twirl", energy: 0.35, nature: "Graceful." },
};
