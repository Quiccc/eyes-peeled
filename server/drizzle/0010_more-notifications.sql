ALTER TABLE "notification_prefs" ADD COLUMN "streak" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_prefs" ADD COLUMN "friend_activity" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "push_tokens" ADD COLUMN "time_zone" text;