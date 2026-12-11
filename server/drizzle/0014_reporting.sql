ALTER TABLE "reports" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "review" text;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "alerted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "hidden_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "reports_status_created_idx" ON "reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "reports_submission_idx" ON "reports" USING btree ("submission_id");--> statement-breakpoint
-- 'resolved' was the only closed state before; every resolved report was acted on or looked at.
UPDATE "reports" SET "status" = 'actioned', "closed_at" = "created_at" WHERE "status" = 'resolved';
