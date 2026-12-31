CREATE TABLE "practice_attempts" (
	"browser_id" text NOT NULL,
	"id" uuid NOT NULL,
	"skill" text NOT NULL,
	"title" text NOT NULL,
	"completed_at" timestamp with time zone NOT NULL,
	"seconds" integer NOT NULL,
	"items" jsonb NOT NULL,
	CONSTRAINT "practice_attempts_browser_id_id_pk" PRIMARY KEY("browser_id","id")
);
--> statement-breakpoint
CREATE TABLE "practice_bookmarks" (
	"browser_id" text NOT NULL,
	"question_id" text NOT NULL,
	CONSTRAINT "practice_bookmarks_browser_id_question_id_pk" PRIMARY KEY("browser_id","question_id")
);
