import { index, type Question, type Session } from "./practice";
import type { SpeakingReport, SpeakingResult } from "./speaking-report";
import type { Attempt } from "./storage";

const traits = [
  { key: "content", label: "Content" },
  { key: "pronunciation", label: "Pronunciation" },
  { key: "fluency", label: "Fluency" },
] as const;

export function speakingTraits(question: Question) {
  return traits.filter(({ key }) => key !== "fluency" || question.kind !== "short");
}

export function speakingAverage(question: Question, report: SpeakingReport) {
  const assessed = speakingTraits(question);
  return assessed.reduce((sum, { key }) => sum + report[key].score, 0) / assessed.length;
}

// Speaking feedback is a practice estimate and stays separate from graded accuracy.
export function speakingFocus(attempts: Attempt[], draft: Session | null) {
  const groups = new Map<Question, SpeakingReport[]>();
  const seen = new Set<string>();
  function collect(id: string, result?: SpeakingResult) {
    if (!result || seen.has(result.recordingId)) return;
    const question = index.get(id);
    if (question?.skill !== "speaking") return;
    seen.add(result.recordingId);
    const reports = groups.get(question) ?? [];
    reports.push(result.report);
    groups.set(question, reports);
  }

  // Take the latest tip from the open session or the most recently completed attempt.
  if (draft) {
    for (const id of draft.checked) collect(id, draft.speakingResults?.[id]);
  }
  const newest = [...attempts].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  for (const attempt of newest) {
    for (const item of attempt.items) collect(item.questionId, item.speakingResult);
  }

  return Array.from(groups, ([question, reports]) => {
    const scores = speakingTraits(question).map(({ key, label }) => ({
      label,
      total: reports.reduce((sum, report) => sum + report[key].score, 0),
    }));
    const lowest = Math.min(...scores.map((score) => score.total));
    const count = reports.length;
    return {
      question,
      count,
      average: scores.reduce((sum, score) => sum + score.total, 0) / (count * scores.length),
      latest: speakingAverage(question, reports[0]),
      weakest: scores.filter((score) => score.total === lowest).map((score) => score.label),
      weakestAverage: lowest / count,
      nextStep: reports[0].nextStep,
    };
  }).sort((a, b) => a.average - b.average || a.latest - b.latest || b.count - a.count);
}
