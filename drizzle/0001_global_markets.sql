CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"symbol" text NOT NULL,
	"condition" text NOT NULL,
	"price" double precision NOT NULL,
	"note" text,
	"status" text DEFAULT 'active' NOT NULL,
	"triggered_price" double precision,
	"triggered_at" timestamp with time zone,
	"seen" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "custom_indicators" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"formula" text NOT NULL,
	"placement" text DEFAULT 'pane' NOT NULL,
	"color" text DEFAULT '#5eead4' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"symbol" text NOT NULL,
	"side" text NOT NULL,
	"type" text NOT NULL,
	"quantity" numeric(24, 8) NOT NULL,
	"trigger_price" double precision NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"oco_group" uuid,
	"trade_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "positions" ALTER COLUMN "quantity" SET DATA TYPE numeric(24, 8);--> statement-breakpoint
ALTER TABLE "positions" ALTER COLUMN "avg_cost_cents" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "predictions" ALTER COLUMN "base_price_cents" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "predictions" ALTER COLUMN "target_price_cents" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "trades" ALTER COLUMN "quantity" SET DATA TYPE numeric(24, 8);--> statement-breakpoint
ALTER TABLE "trades" ALTER COLUMN "price_cents" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "currency" text DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "cost_basis_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "cost_native" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "currency" text DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE "predictions" ADD COLUMN "base_price" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "predictions" ADD COLUMN "target_price" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "predictions" ADD COLUMN "resolved_price" double precision;--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "price" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "currency" text DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "fx_rate" double precision DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "order_type" text DEFAULT 'market' NOT NULL;--> statement-breakpoint
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_indicators" ADD CONSTRAINT "custom_indicators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alerts_user_idx" ON "alerts" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "alerts_active_symbol_idx" ON "alerts" USING btree ("status","symbol");--> statement-breakpoint
CREATE INDEX "custom_indicators_user_idx" ON "custom_indicators" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "orders_user_idx" ON "orders" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_open_symbol_idx" ON "orders" USING btree ("status","symbol");--> statement-breakpoint
UPDATE "positions" SET "cost_basis_cents" = "avg_cost_cents" * "quantity", "cost_native" = ("avg_cost_cents" * "quantity") / 100.0 WHERE "cost_basis_cents" = 0;--> statement-breakpoint
UPDATE "trades" SET "price" = "price_cents" / 100.0 WHERE "price" = 0;--> statement-breakpoint
UPDATE "predictions" SET "base_price" = "base_price_cents" / 100.0, "target_price" = "target_price_cents" / 100.0, "resolved_price" = "resolved_price_cents" / 100.0 WHERE "base_price" = 0;
