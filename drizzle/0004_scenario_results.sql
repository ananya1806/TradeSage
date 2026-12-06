CREATE TABLE "scenario_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"scenario" text NOT NULL,
	"return_pct" double precision NOT NULL,
	"benchmark_pct" double precision NOT NULL,
	"max_drawdown_pct" double precision NOT NULL,
	"trades" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scenario_results" ADD CONSTRAINT "scenario_results_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scenario_results_rank_idx" ON "scenario_results" USING btree ("scenario","return_pct");--> statement-breakpoint
CREATE INDEX "scenario_results_user_idx" ON "scenario_results" USING btree ("user_id");