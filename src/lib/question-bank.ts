import listening from "@/data/listening.json";
import blanks from "@/data/reading-blanks.json";
import choices from "@/data/reading-choices.json";
import speaking from "@/data/speaking.json";
import writing from "@/data/writing.json";
import archivedSummaries from "@/data/writing-archive.json";
import emails from "@/data/writing-emails.json";
import type { Question, QuestionBank } from "./practice";

export const questions: QuestionBank = {
  active: Object.entries({
    listening,
    reading: [...blanks, ...choices],
    speaking,
    writing: [...emails, ...writing],
  }).flatMap(([skill, list]) => list.map((q) => ({ ...q, skill }) as Question)),
  // Old drafts, bookmarks and attempts still refer to the Read Aloud adaptations.
  archived: archivedSummaries.map((q): Question => ({ ...q, skill: "writing", kind: "summary" })),
};
