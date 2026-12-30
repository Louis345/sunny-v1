const SPOKEN = new Set(["karaoke", "reading", "pronunciation", "word-radar", "word_radar"]);

/** Activities where the child's voice is her answer: they keep the microphone even while her companion is muted. */
export const answersOutLoud = (type: string | null | undefined): boolean => type != null && SPOKEN.has(type);
