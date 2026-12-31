CREATE TABLE "practice_drafts" (
	"owner_id" text PRIMARY KEY NOT NULL,
	"value" jsonb,
	"updated_at" timestamp with time zone NOT NULL
);
