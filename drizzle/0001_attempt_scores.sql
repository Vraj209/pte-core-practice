ALTER TABLE "practice_attempts" ADD COLUMN "correct_count" integer GENERATED ALWAYS AS (jsonb_array_length(jsonb_path_query_array(items, '$[*] ? (@.correct == true)'))) STORED;--> statement-breakpoint
ALTER TABLE "practice_attempts" ADD COLUMN "incorrect_count" integer GENERATED ALWAYS AS (jsonb_array_length(jsonb_path_query_array(items, '$[*] ? (@.correct == false)'))) STORED;--> statement-breakpoint
ALTER TABLE "practice_attempts" ADD COLUMN "score_percent" integer GENERATED ALWAYS AS (round(100.0 * jsonb_array_length(jsonb_path_query_array(items, '$[*] ? (@.correct == true)')) / nullif(jsonb_array_length(jsonb_path_query_array(items, '$[*] ? (@.correct == true)')) + jsonb_array_length(jsonb_path_query_array(items, '$[*] ? (@.correct == false)')), 0))::integer) STORED;--> statement-breakpoint
CREATE VIEW "public"."practice_wrong_answers" AS (
  select a.browser_id, a.id as attempt_id, item->>'questionId' as question_id,
         item->'response' as response, item->'expected' as expected
  from practice_attempts a
  cross join lateral jsonb_array_elements(a.items) as item
  where item->'correct' = 'false'::jsonb
);