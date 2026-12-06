ALTER TABLE "positions" DROP COLUMN "avg_cost_cents";--> statement-breakpoint
ALTER TABLE "predictions" DROP COLUMN "base_price_cents";--> statement-breakpoint
ALTER TABLE "predictions" DROP COLUMN "target_price_cents";--> statement-breakpoint
ALTER TABLE "predictions" DROP COLUMN "resolved_price_cents";--> statement-breakpoint
ALTER TABLE "trades" DROP COLUMN "price_cents";