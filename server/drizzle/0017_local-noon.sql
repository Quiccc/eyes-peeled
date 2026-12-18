CREATE TABLE "month_groups" (
	"month" text NOT NULL,
	"slot" smallint NOT NULL,
	"difficulty" text NOT NULL,
	"word_id" uuid NOT NULL,
	CONSTRAINT "month_groups_month_slot_difficulty_pk" PRIMARY KEY("month","slot","difficulty")
);
--> statement-breakpoint
DROP INDEX "daily_words_date_difficulty_idx";--> statement-breakpoint
ALTER TABLE "daily_words" ADD COLUMN "wave" smallint DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "time_zone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "wave" smallint DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pending_wave" smallint;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pending_from" date;--> statement-breakpoint
ALTER TABLE "month_groups" ADD CONSTRAINT "month_groups_word_id_words_id_fk" FOREIGN KEY ("word_id") REFERENCES "public"."words"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_words_date_wave_difficulty_idx" ON "daily_words" USING btree ("date","wave","difficulty");--> statement-breakpoint
-- The days planned so far become the month groups: wave 12 plays slot N on day N.
INSERT INTO "month_groups" ("month", "slot", "difficulty", "word_id")
SELECT to_char("date", 'YYYY-MM'), extract(day FROM "date")::smallint, "difficulty", "word_id" FROM "daily_words";--> statement-breakpoint
-- Future days are made from month_groups when a wave reaches them, so an edited slot isn't shadowed by an old row.
DELETE FROM "daily_words" d
WHERE d."date" > ((now() AT TIME ZONE 'UTC') - interval '12 hours')::date
  AND NOT EXISTS (SELECT 1 FROM "submissions" s WHERE s."daily_word_id" = d."id");
