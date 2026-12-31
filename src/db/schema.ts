import { sql } from "drizzle-orm";
import { integer, jsonb, pgTable, pgView, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { Attempt } from "../lib/storage";
import type { Session } from "../lib/practice";

// One resumable test per signed-in account. A null value marks a finished draft.
export const drafts = pgTable("practice_drafts", {
  ownerId: text("owner_id").primaryKey(),
  value: jsonb("value").$type<Session>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

// Only true/false items contribute. A self-review has no numeric score.
const right = sql`jsonb_array_length(jsonb_path_query_array(items, '$[*] ? (@.correct == true)'))`;
const wrong = sql`jsonb_array_length(jsonb_path_query_array(items, '$[*] ? (@.correct == false)'))`;

export const attempts = pgTable(
  "practice_attempts",
  {
    browserId: text("browser_id").notNull(),
    id: uuid("id").notNull(),
    skill: text("skill").$type<Attempt["skill"]>().notNull(),
    title: text("title").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull(),
    seconds: integer("seconds").notNull(),
    items: jsonb("items").$type<Attempt["items"]>().notNull(),
    correctCount: integer("correct_count").generatedAlwaysAs(right),
    incorrectCount: integer("incorrect_count").generatedAlwaysAs(wrong),
    scorePercent: integer("score_percent").generatedAlwaysAs(
      sql`round(100.0 * ${right} / nullif(${right} + ${wrong}, 0))::integer`,
    ),
  },
  (table) => [primaryKey({ columns: [table.browserId, table.id] })],
);

// Query mistakes individually without a second write that could fall out of sync.
export const wrongAnswers = pgView("practice_wrong_answers", {
  browserId: text("browser_id"),
  attemptId: uuid("attempt_id"),
  questionId: text("question_id"),
  response: jsonb("response").$type<string[]>(),
  expected: jsonb("expected").$type<string[]>(),
}).as(sql`
  select a.browser_id, a.id as attempt_id, item->>'questionId' as question_id,
         item->'response' as response, item->'expected' as expected
  from practice_attempts a
  cross join lateral jsonb_array_elements(a.items) as item
  where item->'correct' = 'false'::jsonb
`);

export const bookmarks = pgTable(
  "practice_bookmarks",
  {
    browserId: text("browser_id").notNull(),
    questionId: text("question_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.browserId, table.questionId] })],
);
