CREATE TABLE "chipwars" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ran_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "factions" (
	"id" text PRIMARY KEY NOT NULL,
	"pot" bigint DEFAULT 0 NOT NULL,
	"season_score" bigint DEFAULT 0 NOT NULL,
	"drill5_count" integer DEFAULT 0 NOT NULL,
	"score_reached_at" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "microseason_gains" (
	"idx" integer NOT NULL,
	"faction" text NOT NULL,
	"gain" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "microseason_gains_idx_faction_pk" PRIMARY KEY("idx","faction")
);
--> statement-breakpoint
CREATE TABLE "microseasons" (
	"idx" integer PRIMARY KEY NOT NULL,
	"started_at" bigint NOT NULL,
	"closed_at" bigint,
	"winner" text
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY NOT NULL,
	"platform" text NOT NULL,
	"platform_uid" text NOT NULL,
	"name" text NOT NULL,
	"faction" text NOT NULL,
	"state" jsonb NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	"last_active_at" bigint NOT NULL,
	"drill" integer NOT NULL,
	"pending_drill" integer NOT NULL,
	"radar" integer NOT NULL,
	"processor_auto" integer NOT NULL,
	"processor_smelt" integer NOT NULL,
	"storage" integer NOT NULL,
	"reactor" integer NOT NULL,
	"comm" integer NOT NULL,
	"teleport" integer NOT NULL,
	"contribution" bigint NOT NULL,
	"processed" bigint NOT NULL,
	"deposited" bigint NOT NULL,
	"total_mined" bigint NOT NULL,
	"total_stock" bigint NOT NULL,
	"rare_mined" bigint NOT NULL,
	"mined_by_level" jsonb NOT NULL,
	"stock_by_level" jsonb NOT NULL,
	"daily_streak" integer NOT NULL,
	"daily_day" integer NOT NULL,
	"daily_taps" double precision NOT NULL,
	"daily_mined" double precision NOT NULL,
	"daily_processed" double precision NOT NULL,
	"daily_deposited" double precision NOT NULL,
	"daily_commands" integer NOT NULL,
	"enhancer_count" integer NOT NULL,
	"enhancer_power" integer NOT NULL,
	"weapons" jsonb NOT NULL,
	CONSTRAINT "players_platform_uid_unique" UNIQUE("platform","platform_uid")
);
--> statement-breakpoint
CREATE TABLE "rate_buckets" (
	"key" text PRIMARY KEY NOT NULL,
	"tokens" double precision NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "season" (
	"id" smallint PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"created_at" bigint NOT NULL,
	"started_at" bigint,
	"ended_at" bigint,
	CONSTRAINT "season_single_row" CHECK ("season"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"player_id" uuid NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_players_faction_drill" ON "players" USING btree ("faction","drill");--> statement-breakpoint
CREATE INDEX "idx_players_last_active" ON "players" USING btree ("last_active_at");--> statement-breakpoint
CREATE INDEX "idx_sessions_player" ON "sessions" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_created" ON "sessions" USING btree ("created_at");