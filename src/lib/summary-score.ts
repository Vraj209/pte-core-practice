import { z } from "zod";
import { wordCount, type Question } from "./practice";

export type SummaryKind = "summary" | "spokenSummary";
export function isSummary(q?: Question): q is Question & { kind: SummaryKind } {
  return q?.kind === "summary" || q?.kind === "spokenSummary";
}

export const summaryNote = z.string().min(1).max(450);
const trait = z.strictObject({ score: z.int().min(0).max(2), feedback: summaryNote });
export const writtenAssessment = z.strictObject({
  content: trait,
  grammar: trait,
  vocabulary: trait,
  nextStep: summaryNote,
});
const spokenAssessment = writtenAssessment.extend({ spelling: trait });
export const summaryResultSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("summary"), form: trait, assessment: writtenAssessment.nullable() }),
    z.strictObject({
      kind: z.literal("spokenSummary"),
      form: trait,
      assessment: spokenAssessment.nullable(),
    }),
  ])
  .refine(({ form, assessment }) => (form.score === 0) === (assessment === null));

export type SummaryResult = z.infer<typeof summaryResultSchema>;
export const summaryMax = (kind: SummaryKind) => (kind === "summary" ? 8 : 10);

export function summaryTotal({ form, assessment }: SummaryResult) {
  if (!form.score || !assessment?.content.score) return 0;
  return (
    form.score +
    assessment.content.score +
    assessment.grammar.score +
    assessment.vocabulary.score +
    ("spelling" in assessment ? assessment.spelling.score : 0)
  );
}

// Use the partial-credit tables on pp. 31 and 36 of the 2026 PTE Core Score Guide.
export function summaryForm(kind: SummaryKind, answer: string) {
  const [min, max] = kind === "summary" ? [25, 50] : [20, 30];
  const count = wordCount(answer);
  const length = count + (count === 1 ? " word. " : " words. ");
  const goal = `Aim for ${min}–${max} words.`;
  if (count < 5 || count > max + 10)
    return {
      score: 0,
      feedback: length + `Write between 5 and ${max + 10} words to receive credit. ` + goal,
    };
  if (/[A-Z]/.test(answer) && !/[a-z]/.test(answer))
    return { score: 0, feedback: length + "Use sentence case instead of all capitals." };
  const lines = answer
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.every((line) => /^(?:[-*•‣▪–—]|\d+[.)]\s)/.test(line)))
    return { score: 0, feedback: length + "Turn your list into a connected summary in complete sentences." };
  if (!/[.,!?;:…]/.test(answer))
    return { score: 0, feedback: length + "Add punctuation to make the sentences clear." };
  return count < min || count > max
    ? { score: 1, feedback: length + goal }
    : { score: 2, feedback: length + `You’re within the ${min}–${max} word target.` };
}
