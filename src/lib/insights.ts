import { assess, type AttemptItem } from "./attempts";
import {
  bank,
  completed,
  dictationDiff,
  graded,
  index,
  matchesAnswer,
  type Kind,
  type Question,
  type Session,
  type Skill,
} from "./practice";
import type { Attempt } from "./storage";

export const SCORE_GUIDE =
  "https://www.pearsonpte.com/content/dam/ELL/pte/pearsonpte/pdfs/PTE-Core-Score-Guide-2026.pdf";
// A practice recommendation needs some evidence. Pearson doesn't set a weak-area threshold.
export const MIN_MEASURED = 5;

export type Counts = { total: number; completed: number; remaining: number };
type Guidance = { assessed: Skill[]; rule: string; tip: string };
export type TypeInsight = Counts &
  Guidance & {
    skill: Skill;
    kind: Kind;
    measured: number;
    earned: number;
    possible: number;
    percent: number | null;
  };
export type Insights = Counts & {
  completedIds: Set<string>;
  correctIds: Set<string>;
  wrongIds: Set<string>;
  bySkill: Record<Skill, Counts>;
  sections: TypeInsight[];
  weakest: TypeInsight[];
};

// Pearson PTE Core Score Guide, pp. 24–38. Integrated tasks count once for
// completion, under the section where the learner practises them.
function guidance({ skill, kind }: Question): Guidance {
  const review = "Compare your response with the sample.";
  switch (kind) {
    case "dropdown":
      return {
        assessed: ["reading", "writing"],
        rule: "Each correct blank earns one point.",
        tip: "Read both sides of each gap. Check the grammar and meaning of your choice.",
      };
    case "blanks":
      return skill === "listening"
        ? {
            assessed: ["listening", "writing"],
            rule: "Each correctly spelled word in its blank earns one point.",
            tip: "Follow the transcript and check each missing word for spelling and plural endings.",
          }
        : {
            assessed: ["reading"],
            rule: "Each correct blank earns one point.",
            tip: "Look for words that commonly go together, then check the grammar.",
          };
    case "order":
      return {
        assessed: ["reading"],
        rule: "Each adjacent pair in the correct order earns one point.",
        tip: "Find the topic sentence, then match pronouns and transitions to the ideas they follow.",
      };
    case "multiple":
    case "highlight":
      return {
        assessed: kind === "highlight" ? ["listening", "reading"] : [skill],
        rule: "Each correct selection adds one point. Each wrong selection subtracts one, down to zero.",
        tip:
          kind === "highlight"
            ? "Follow the recording word by word. Mark only differences you hear."
            : "Check each choice against the main idea and supporting details before selecting it.",
      };
    case "single":
    case "missing":
      return {
        assessed: [skill],
        rule: "A correct answer earns one point.",
        tip:
          kind === "missing"
            ? "Use the topic and the final phrase to predict how the recording ends."
            : "Read the question first and look for evidence that supports one choice.",
      };
    case "dictation":
      return {
        assessed: ["listening", "writing"],
        rule: "Practice awards one point per correctly spelled word matched in sequence.",
        tip: "Recall the sentence in short phrases, then check word order, spelling and small missing words.",
      };
    case "spokenSummary":
      return {
        assessed: ["listening", "writing"],
        rule: "AI summary feedback is scored out of 10 and kept separate from graded accuracy.",
        tip: "Summarize the key points in 20–30 words and check your spelling.",
      };
    case "aloud":
      return {
        assessed: ["reading", "speaking"],
        rule: review,
        tip: "Pause at punctuation and stress the words that carry meaning.",
      };
    case "repeat":
      return {
        assessed: ["listening", "speaking"],
        rule: review,
        tip: "Listen for groups of words and repeat them with the same rhythm.",
      };
    case "short":
      return {
        assessed: ["listening", "speaking"],
        rule: review,
        tip: "Answer promptly with a word or short phrase.",
      };
    case "describe":
      return {
        assessed: ["speaking"],
        rule: review,
        tip: "Give the main idea first, then describe details that support it.",
      };
    case "situation":
      return {
        assessed: ["speaking"],
        rule: review,
        tip: "Match your tone to the person and address each part of the situation.",
      };
    case "summary":
      return {
        assessed: ["reading", "writing"],
        rule: "AI summary feedback is scored out of 8 and kept separate from graded accuracy.",
        tip: "Capture the main point and its support in 25–50 words.",
      };
    case "email":
      return {
        assessed: ["writing"],
        rule: "AI practice estimates are separate from graded accuracy.",
        tip: "Check the greeting, each requested detail, your closing and the word limit.",
      };
  }
}

// Raw points for coaching only. Attempt history and mistake review keep their exact verdicts.
function points(q: Question, response: string[], expected = q.answers) {
  switch (q.kind) {
    case "dropdown":
    case "blanks": {
      const earned = expected.filter((word, i) => matchesAnswer(q.kind, word, response[i])).length;
      return { earned, possible: expected.length };
    }
    case "multiple":
    case "highlight": {
      let score = 0;
      for (const selection of new Set(response)) score += expected.includes(selection) ? 1 : -1;
      return { earned: Math.max(0, score), possible: expected.length };
    }
    case "order": {
      const pairs = expected
        .slice(1)
        .filter((word, i) => response.some((entry, j) => entry === expected[i] && response[j + 1] === word));
      return { earned: pairs.length, possible: expected.length - 1 };
    }
    case "dictation": {
      const diff = dictationDiff(expected[0], response[0]);
      return {
        earned: diff.filter((t) => t.state === "ok").length,
        possible: diff.filter((t) => t.state !== "extra").length,
      };
    }
    default:
      return { earned: Number(response.length === 1 && response[0] === expected[0]), possible: 1 };
  }
}

function latestAnswers(attempts: Attempt[], draft?: Session | null) {
  const latest = new Map<string, AttemptItem>();
  if (draft) {
    for (const id of draft.ids) {
      const q = index.get(id);
      if (q && draft.editing !== id && completed(q, draft.responses[id])) {
        latest.set(id, assess(id, draft.responses[id]));
      }
    }
  }
  // A skipped or unfinished retry never erases an earlier answer.
  const newestFirst = [...attempts].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  for (const attempt of newestFirst) {
    for (const item of attempt.items) {
      if (latest.has(item.questionId)) continue;
      const q = index.get(item.questionId);
      if (q && completed(q, item.response)) latest.set(q.id, item);
    }
  }
  return latest;
}

function empty(): Counts {
  return { total: 0, completed: 0, remaining: 0 };
}

export function buildInsights(attempts: Attempt[], draft?: Session | null): Insights {
  const answers = latestAnswers(attempts, draft);
  const completedIds = new Set<string>();
  const correctIds = new Set<string>();
  const wrongIds = new Set<string>();
  const bySkill = { listening: empty(), reading: empty(), speaking: empty(), writing: empty() };
  const groups = new Map<string, TypeInsight>();
  for (const q of bank) {
    const key = q.skill + "/" + q.kind;
    let section = groups.get(key);
    if (!section) {
      section = {
        ...empty(),
        ...guidance(q),
        skill: q.skill,
        kind: q.kind,
        measured: 0,
        earned: 0,
        possible: 0,
        percent: null,
      };
      groups.set(key, section);
    }
    const answer = answers.get(q.id);
    const skill = bySkill[q.skill];
    section.total++;
    skill.total++;
    if (!answer) {
      section.remaining++;
      skill.remaining++;
      continue;
    }
    // Only current bank questions contribute to coverage, even when history includes retired tasks.
    completedIds.add(q.id);
    section.completed++;
    skill.completed++;
    if (!graded(q) || answer.correct === null) continue;
    // Retrying a question depends on its exact verdict, even when it earned partial credit.
    if (answer.correct) correctIds.add(q.id);
    else wrongIds.add(q.id);
    const { earned, possible } = points(q, answer.response, answer.expected);
    section.measured++;
    section.earned += earned;
    section.possible += possible;
  }
  const sections = [...groups.values()];
  let lowest = 1;
  const weakest: TypeInsight[] = [];
  for (const section of sections) {
    if (!section.possible) continue;
    const fraction = section.earned / section.possible;
    section.percent = fraction === 1 ? 100 : Math.min(99, Math.round(100 * fraction));
    if (section.measured < MIN_MEASURED || fraction === 1 || fraction > lowest) continue;
    if (fraction < lowest) {
      lowest = fraction;
      weakest.length = 0;
    }
    weakest.push(section);
  }
  return {
    total: bank.length,
    completed: completedIds.size,
    remaining: bank.length - completedIds.size,
    completedIds,
    correctIds,
    wrongIds,
    bySkill,
    sections,
    weakest,
  };
}
