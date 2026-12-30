import type { TutorSubject } from "./tutorMind";

/** Everything a tutor's subject brings to the shared mind (contract 87). A subject not listed works with its name alone. */
const SUBJECTS: Record<string, Omit<TutorSubject, "subject">> = {
  math: { answersAre: "asked is the question as she read it; wrote is her answer." },
  spelling: { answersAre: "asked is the word she heard; wrote is how she spelled it." },
};
export const tutorSubject = (subject: string): TutorSubject => ({ subject, ...SUBJECTS[subject] });
