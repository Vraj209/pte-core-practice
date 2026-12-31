import { grade, index, type Session } from "./practice";
import type { EmailResult } from "./email-score";
import type { SummaryResult } from "./summary-score";
import type { SpeakingResult } from "./speaking-report";

export type AttemptItem = {
  questionId: string;
  response: string[];
  correct: boolean | null;
  expected?: string[];
  emailResult?: EmailResult;
  speakingResult?: SpeakingResult;
  summaryResult?: SummaryResult;
};

export function assessDraftItem(draft: Session, id: string) {
  return assess(
    id,
    draft.responses[id] ?? [],
    draft.emailResults?.[id],
    draft.speakingResults?.[id],
    draft.summaryResults?.[id],
  );
}

// Use the same rules for a newly finished test and for older browser-only attempts.
// Keep the key used at submission so a later edit cannot change the review.
export function assess(
  questionId: string,
  response: string[],
  emailResult?: EmailResult,
  speakingResult?: SpeakingResult,
  summaryResult?: SummaryResult,
): AttemptItem {
  const question = index.get(questionId);
  if (!question) return { questionId, response, correct: null };
  const correct = grade(question, response);
  return {
    questionId,
    response,
    correct,
    ...(correct !== null && { expected: question.answers }),
    ...(question.section === "email" && emailResult && { emailResult }),
    ...(question.skill === "speaking" && speakingResult && { speakingResult }),
    ...(summaryResult && question.kind === summaryResult.kind && { summaryResult }),
  };
}
