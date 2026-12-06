CREATE TABLE `quant_rankings` (
	`ranking_run_id` text NOT NULL,
	`security_id` text NOT NULL,
	`eligible` integer NOT NULL,
	`rank` integer,
	`hold_rank` integer,
	`total_score` real,
	`failed` text,
	`detail_json` text NOT NULL,
	PRIMARY KEY(`ranking_run_id`, `security_id`),
	FOREIGN KEY (`ranking_run_id`) REFERENCES `ranking_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `qr_rank` ON `quant_rankings` (`ranking_run_id`,`rank`);--> statement-breakpoint
CREATE TABLE `ranking_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`strategy_version_id` text NOT NULL,
	`snapshot_id` text NOT NULL,
	`content_hash` text NOT NULL,
	`funnel_json` text NOT NULL,
	`built_at` text NOT NULL,
	FOREIGN KEY (`strategy_version_id`) REFERENCES `strategy_versions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`snapshot_id`) REFERENCES `market_snapshots`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ranking_runs_unique` ON `ranking_runs` (`strategy_version_id`,`snapshot_id`);--> statement-breakpoint
CREATE TABLE `strategy_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`philosophy` text NOT NULL,
	`name` text NOT NULL,
	`engine_version` integer NOT NULL,
	`config_json` text NOT NULL,
	`config_hash` text NOT NULL,
	`frozen_at` text NOT NULL
);
