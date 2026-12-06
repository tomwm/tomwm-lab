CREATE TABLE `companies` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`country` text NOT NULL,
	`cik` text,
	`sic` text,
	`sector` text,
	`industry` text,
	`sector_source` text,
	`sector_as_of` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `companies_cik` ON `companies` (`cik`);--> statement-breakpoint
CREATE TABLE `corporate_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`security_id` text NOT NULL,
	`kind` text NOT NULL,
	`ex_date` text NOT NULL,
	`pay_date` text,
	`ratio_num` real,
	`ratio_den` real,
	`amount_e4` integer,
	`currency` text,
	`source` text NOT NULL,
	`retrieved_at` text NOT NULL,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ca_security` ON `corporate_actions` (`security_id`,`ex_date`);--> statement-breakpoint
CREATE TABLE `exchanges` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`country` text NOT NULL,
	`currency` text NOT NULL,
	`timezone` text NOT NULL,
	`opens` text NOT NULL,
	`closes` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `financial_facts` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`tag` text NOT NULL,
	`unit` text NOT NULL,
	`period_start` text,
	`period_end` text NOT NULL,
	`value` real NOT NULL,
	`form` text NOT NULL,
	`fiscal_year` integer,
	`fiscal_period` text,
	`accession` text NOT NULL,
	`filed_at` text NOT NULL,
	`source` text NOT NULL,
	`retrieved_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `facts_company_tag` ON `financial_facts` (`company_id`,`tag`,`period_end`);--> statement-breakpoint
CREATE INDEX `facts_filed` ON `financial_facts` (`company_id`,`filed_at`);--> statement-breakpoint
CREATE TABLE `fx_rates` (
	`base` text NOT NULL,
	`quote` text NOT NULL,
	`date` text NOT NULL,
	`rate` real NOT NULL,
	`source` text NOT NULL,
	`retrieved_at` text NOT NULL,
	`quality` text NOT NULL,
	PRIMARY KEY(`base`, `quote`, `date`, `source`)
);
--> statement-breakpoint
CREATE TABLE `ingestion_events` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`dataset` text NOT NULL,
	`subject` text,
	`started_at` text NOT NULL,
	`rows_in` integer NOT NULL,
	`rows_rejected` integer NOT NULL,
	`status` text NOT NULL,
	`message` text
);
--> statement-breakpoint
CREATE INDEX `ingest_dataset` ON `ingestion_events` (`dataset`,`started_at`);--> statement-breakpoint
CREATE TABLE `interest_rates` (
	`series` text NOT NULL,
	`date` text NOT NULL,
	`rate_pct` real NOT NULL,
	`source` text NOT NULL,
	`retrieved_at` text NOT NULL,
	PRIMARY KEY(`series`, `date`)
);
--> statement-breakpoint
CREATE TABLE `job_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`job` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 1 NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`summary` text,
	`error` text
);
--> statement-breakpoint
CREATE TABLE `market_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`as_of` text NOT NULL,
	`universe_version_id` text NOT NULL,
	`content_hash` text NOT NULL,
	`stats_json` text NOT NULL,
	`built_at` text NOT NULL,
	FOREIGN KEY (`universe_version_id`) REFERENCES `universe_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `price_bars` (
	`security_id` text NOT NULL,
	`date` text NOT NULL,
	`open_e4` integer,
	`high_e4` integer,
	`low_e4` integer,
	`close_e4` integer,
	`volume` integer,
	`currency` text NOT NULL,
	`source` text NOT NULL,
	`retrieved_at` text NOT NULL,
	`quality` text NOT NULL,
	PRIMARY KEY(`security_id`, `date`, `source`),
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `bars_date` ON `price_bars` (`date`);--> statement-breakpoint
CREATE TABLE `securities` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text,
	`exchange_id` text,
	`currency` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`delisted_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`exchange_id`) REFERENCES `exchanges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `securities_company` ON `securities` (`company_id`);--> statement-breakpoint
CREATE TABLE `security_identifiers` (
	`security_id` text NOT NULL,
	`scheme` text NOT NULL,
	`value` text NOT NULL,
	`valid_from` text NOT NULL,
	`valid_to` text,
	PRIMARY KEY(`security_id`, `scheme`, `valid_from`),
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ident_lookup` ON `security_identifiers` (`scheme`,`value`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `snapshot_metrics` (
	`snapshot_id` text NOT NULL,
	`security_id` text NOT NULL,
	`metric` text NOT NULL,
	`value` real,
	`note` text,
	PRIMARY KEY(`snapshot_id`, `security_id`, `metric`),
	FOREIGN KEY (`snapshot_id`) REFERENCES `market_snapshots`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sm_metric` ON `snapshot_metrics` (`snapshot_id`,`metric`);--> statement-breakpoint
CREATE TABLE `system_events` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`level` text NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`ref` text
);
--> statement-breakpoint
CREATE TABLE `universe_members` (
	`universe_version_id` text NOT NULL,
	`security_id` text NOT NULL,
	`indexes` text NOT NULL,
	PRIMARY KEY(`universe_version_id`, `security_id`),
	FOREIGN KEY (`universe_version_id`) REFERENCES `universe_versions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `universe_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`universe_id` text NOT NULL,
	`version` integer NOT NULL,
	`rules_json` text NOT NULL,
	`sources_json` text NOT NULL,
	`member_count` integer NOT NULL,
	`content_hash` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`universe_id`) REFERENCES `universes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `universes` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text
);
