ALTER TABLE recommendation_receipts ADD COLUMN price INTEGER;
--> statement-breakpoint
ALTER TABLE recommendation_receipts ADD COLUMN prior_price INTEGER;
--> statement-breakpoint
ALTER TABLE recommendation_receipts ADD COLUMN prior_sent_at TEXT;
