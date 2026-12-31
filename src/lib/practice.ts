import type { Attempt } from "./storage";
import type { EmailResult } from "./email-score";
import type { SummaryResult } from "./summary-score";
import type { SpeakingResult } from "./speaking-report";
import listening from "@/data/listening.json";
import blanks from "@/data/reading-blanks.json";
import choices from "@/data/reading-choices.json";
import speaking from "@/data/speaking.json";
import writing from "@/data/writing.json";
import archivedSummaries from "@/data/writing-archive.json";
import emails from "@/data/writing-emails.json";

export const skillNames = {
  listening: "Listening",
  reading: "Reading",
  speaking: "Speaking",
  writing: "Writing",
  mixed: "Listening & reading",
};
export type Skill = Exclude<keyof typeof skillNames, "mixed">;
export const skills: Skill[] = ["listening", "reading", "speaking", "writing"];

export const types = {
  dictation: "Write from dictation",
  dropdown: "Reading & writing · Fill in the blanks",
  blanks: "Fill in the blanks",
  highlight: "Highlight incorrect words",
  single: "Multiple choice, single answer",
  multiple: "Multiple choice, multiple answers",
  missing: "Select missing word",
  spokenSummary: "Summarize spoken text",
  order: "Reorder paragraphs",
  aloud: "Read aloud",
  repeat: "Repeat sentence",
  short: "Answer a short question",
  situation: "Respond to a situation",
  describe: "Describe image",
  summary: "Summarize written text",
  email: "Write an email",
};
export type Kind = keyof typeof types;
export type Question = {
  id: string;
  kind: Kind;
  skill: Skill;
  title: string;
  source: string;
  section?: "01" | "02" | "03" | "04" | "05" | "email";
  number?: number;
  suggested?: boolean;
  choices?: string[][];
  category?: string;
  points?: string[];
  minWords?: number;
  maxWords?: number;
  prompt?: string;
  passage?: string;
  audio?: string;
  image?: string;
  options?: string[];
  answers: string[];
  explanation?: string;
};
export const bank = Object.entries({
  listening,
  reading: [...blanks, ...choices],
  speaking,
  writing: [...emails, ...writing],
}).flatMap(([skill, list]) => list.map((q) => ({ ...q, skill }) as Question));
export const index = new Map(bank.map((q) => [q.id, q]));
// Old drafts, bookmarks and attempts still refer to the Read Aloud adaptations.
for (const q of archivedSummaries) {
  index.set(q.id, { ...q, skill: "writing", kind: "summary" });
}

export const bySkill = (skill: Attempt["skill"]) =>
  bank.filter((q) =>
    skill === "mixed" ? q.skill === "reading" || q.skill === "listening" : q.skill === skill,
  );
export const graded = (q: Question) =>
  (q.skill === "listening" && q.kind !== "spokenSummary") || (q.skill === "reading" && !q.suggested);

export const materials = { all: "All", pdf: "My PDFs", extra: "Extra practice" };
export type Material = keyof typeof materials;
export function fromMaterial(pool: Question[], material: Material) {
  return material === "all" ? pool : pool.filter((q) => Boolean(q.section) === (material === "pdf"));
}

export function emailLength(q: Question) {
  if (!q.minWords) return "";
  return q.maxWords ? `Write ${q.minWords}–${q.maxWords} words.` : `Write at least ${q.minWords} words.`;
}

export type Session = {
  id: string;
  skill: Attempt["skill"];
  title: string;
  ids: string[];
  position: number;
  seconds: number;
  responses: Record<string, string[]>;
  checked: string[];
  editing?: string;
  emailDeadlines?: Record<string, number>;
  summaryDeadlines?: Record<string, number>;
  summaryTimerVersion?: 2;
  emailResults?: Record<string, EmailResult>;
  summaryResults?: Record<string, SummaryResult>;
  speakingResults?: Record<string, SpeakingResult>;
};

// The source letters stay with their paragraphs through shuffling, sorting and review.
export function paragraphLetter(q: Question, sentence: string) {
  return String.fromCharCode(65 + q.options!.indexOf(sentence));
}

export function shuffle<T>(input: T[]): T[] {
  const a = [...input];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function matchesAnswer(kind: Kind, expected: string, response = "") {
  return kind === "blanks" || kind === "dictation"
    ? normalize(expected) === normalize(response)
    : expected === response;
}

export function grade(q: Question, response: string[]): boolean | null {
  if (!graded(q)) return null;
  if (response.length !== q.answers.length) return false;
  if (q.kind === "multiple" || q.kind === "highlight") return q.answers.every((a) => response.includes(a));
  return q.answers.every((a, i) => matchesAnswer(q.kind, a, response[i]));
}

export function completed(q: Question, response: string[] = []) {
  if (q.kind === "blanks" || q.kind === "dropdown" || q.kind === "order")
    return q.answers.every((_, i) => response[i]?.trim());
  return response.some((r) => r.trim());
}

// Free text and multi-select answers don't have a final selection event.
export function scoreOnLeave(q: Question) {
  return (
    graded(q) &&
    (q.kind === "dictation" ||
      q.kind === "multiple" ||
      q.kind === "highlight" ||
      (q.kind === "blanks" && !q.options && !q.choices))
  );
}

export function sessionProgress({
  ids,
  responses,
  checked,
  editing,
}: Pick<Session, "ids" | "responses" | "checked" | "editing">) {
  const locked = new Set(checked);
  const incomplete: number[] = [];
  const counts = { correct: 0, incorrect: 0, self: 0, remaining: 0 };
  let gradable = 0;
  const states = ids.map((id, i) => {
    const q = index.get(id)!;
    const value = responses[id] ?? [];
    if (graded(q)) gradable++;
    if (!locked.has(id)) {
      const filled = completed(q, value);
      if (!filled) incomplete.push(i);
      if (!filled || editing === id) {
        counts.remaining++;
        return value.some((v) => v.trim()) ? "partial" : "unanswered";
      }
    }
    const result = grade(q, value);
    const state = result === null ? "self" : result ? "correct" : "incorrect";
    counts[state]++;
    return state;
  });
  return { counts, states, gradable, incomplete };
}

// Align the two sentences so an omitted word doesn't shift every later comparison.
export function dictationDiff(answer: string, response: string) {
  const expected = normalize(answer).split(" ").filter(Boolean);
  const input = normalize(response).split(" ").filter(Boolean).slice(0, 500);
  const lcs = Array.from({ length: expected.length + 1 }, () => new Uint16Array(input.length + 1));
  for (let i = expected.length - 1; i >= 0; i--) {
    for (let j = input.length - 1; j >= 0; j--) {
      lcs[i][j] = expected[i] === input[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const diff: { word: string; state: "extra" | "missing" | "ok" }[] = [];
  let i = 0,
    j = 0;
  while (i < expected.length || j < input.length) {
    if (expected[i] === input[j]) {
      diff.push({ word: input[j++], state: "ok" });
      i++;
    } else if (i === expected.length || (j < input.length && lcs[i][j + 1] >= lcs[i + 1][j])) {
      diff.push({ word: input[j++], state: "extra" });
    } else diff.push({ word: expected[i++], state: "missing" });
  }
  return diff;
}

export function score(a: Attempt) {
  const total = a.items.filter((x) => x.correct !== null).length;
  const right = a.items.filter((x) => x.correct).length;
  return { total, right, wrong: total - right, percent: total ? Math.round((right * 100) / total) : null };
}

export function streak(attempts: Attempt[]) {
  const dates = new Set(attempts.map((a) => new Date(a.completedAt).toDateString()));
  const date = new Date();
  if (!dates.has(date.toDateString())) date.setDate(date.getDate() - 1);
  let days = 0;
  while (dates.has(date.toDateString())) {
    days++;
    date.setDate(date.getDate() - 1);
  }
  return days;
}

export const time = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
export const countLabel = (n: number) => n + (n === 1 ? " question" : " questions");
export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
export const newId = () => {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  // randomUUID is unavailable when previewing on a LAN address over HTTP.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes,
    (byte, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + byte.toString(16).padStart(2, "0"),
  ).join("");
};
