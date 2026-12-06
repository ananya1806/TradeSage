ALTER TABLE "cash_ledger" ADD COLUMN "original_currency" text;--> statement-breakpoint
UPDATE "cash_ledger" SET "original_currency" = "currency", "currency" = 'USD' WHERE "currency" <> 'USD' AND "original_currency" IS NULL;
