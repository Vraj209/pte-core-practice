import { wordCount } from "./practice";
import type { EmailAssessment } from "./email-rubric";

export type EmailResult = {
  form: { score: number; feedback: string };
  assessment: EmailAssessment | null;
};

// Pearson PTE Core Score Guide pp. 7, 32–34. The suggested writing target
// is narrower than the band that earns full Form points.
export function emailForm(answer: string) {
  const count = wordCount(answer);
  const length = count + (count === 1 ? " word. " : " words. ");
  if (count < 30 || count > 140)
    return {
      score: 0,
      feedback: length + "Write at least 30 and at most 140 words to receive credit. Aim for 80–120.",
    };
  if (/[A-Z]/.test(answer) && !/[a-z]/.test(answer))
    return { score: 0, feedback: length + "Use sentence case. An email in all capitals receives no credit." };
  if (!/[.,!?;:…]/.test(answer))
    return {
      score: 0,
      feedback: length + "Add punctuation to separate your sentences and close your greeting.",
    };
  return count < 50 || count > 120
    ? { score: 1, feedback: length + "Write 50–120 words for full Form credit." }
    : { score: 2, feedback: length + "You’re within the 50–120 word range for full Form credit." };
}

export function emailTotal({ form, assessment: a }: EmailResult) {
  if (!form.score || !a?.content.score) return 0;
  return (
    form.score +
    a.content.score +
    a.conventions.score +
    a.organization.score +
    a.vocabulary.score +
    a.grammar.score +
    a.spelling.score
  );
}
