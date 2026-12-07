CREATE TABLE `ai_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`request_hash` text NOT NULL,
	`valid` integer NOT NULL,
	`retries` integer NOT NULL,
	`error` text,
	`response_json` text,
	`validation_json` text,
	`usage_ids_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `decision_rounds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `ai_interventions` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`security_id` text NOT NULL,
	`ai_decision_id` text NOT NULL,
	`kind` text NOT NULL,
	`grounds_json` text NOT NULL,
	`quant_action` text NOT NULL,
	`ai_action` text NOT NULL,
	`quant_gbp_e4` integer NOT NULL,
	`ai_gbp_e4` integer NOT NULL,
	`rationale` text NOT NULL,
	`evidence_json` text NOT NULL,
	`expected_benefit` text NOT NULL,
	`risks` text NOT NULL,
	`confidence` real NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `decision_rounds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ai_decision_id`) REFERENCES `ai_decisions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `aiv_portfolio` ON `ai_interventions` (`portfolio_id`,`round_id`);--> statement-breakpoint
CREATE TABLE `ai_round_state` (
	`round_id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`research_handle` text,
	`decision_handle` text,
	`message` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `decision_rounds`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cost_allocations` (
	`usage_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`share_e4` integer NOT NULL,
	`cost_gbp_e4` integer NOT NULL,
	`rule` text NOT NULL,
	PRIMARY KEY(`usage_id`, `portfolio_id`),
	FOREIGN KEY (`usage_id`) REFERENCES `model_usage`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `counterfactual_outcomes` (
	`counterfactual_id` text NOT NULL,
	`horizon_days` integer NOT NULL,
	`evaluated_on` text NOT NULL,
	`ref_open_e4` integer NOT NULL,
	`ref_fx` real NOT NULL,
	`security_return` real NOT NULL,
	`cash_return` real NOT NULL,
	`value_added_gbp_e4` integer NOT NULL,
	PRIMARY KEY(`counterfactual_id`, `horizon_days`),
	FOREIGN KEY (`counterfactual_id`) REFERENCES `counterfactuals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `counterfactuals` (
	`id` text PRIMARY KEY NOT NULL,
	`intervention_id` text NOT NULL,
	`security_id` text NOT NULL,
	`ref_date` text NOT NULL,
	`diff_gbp_e4` integer NOT NULL,
	FOREIGN KEY (`intervention_id`) REFERENCES `ai_interventions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`company_id` text NOT NULL,
	`form` text NOT NULL,
	`filed_at` text NOT NULL,
	`report_date` text,
	`url` text NOT NULL,
	`sections_json` text NOT NULL,
	`chars` integer NOT NULL,
	`retrieved_at` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `documents_company` ON `documents` (`company_id`,`filed_at`);--> statement-breakpoint
CREATE TABLE `model_usage` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`purpose` text NOT NULL,
	`round_id` text,
	`batch` integer NOT NULL,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`cache_read_tokens` integer NOT NULL,
	`cache_write_tokens` integer NOT NULL,
	`cost_usd_e4` integer NOT NULL,
	`cost_gbp_e4` integer NOT NULL,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `usage_at` ON `model_usage` (`at`);--> statement-breakpoint
CREATE TABLE `quant_recommendations` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`security_id` text NOT NULL,
	`action` text NOT NULL,
	`reasons` text NOT NULL,
	`estimate_gbp_e4` integer NOT NULL,
	`detail_json` text NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `decision_rounds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `qr_portfolio` ON `quant_recommendations` (`portfolio_id`,`round_id`);--> statement-breakpoint
CREATE TABLE `research_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`security_id` text NOT NULL,
	`snapshot_id` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` text NOT NULL,
	`info_mode` text NOT NULL,
	`valid` integer NOT NULL,
	`error` text,
	`report_json` text,
	`recommendation` text,
	`confidence` real,
	`fair_value_low_e4` integer,
	`fair_value_high_e4` integer,
	`document_ids_json` text NOT NULL,
	`usage_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`snapshot_id`) REFERENCES `market_snapshots`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`usage_id`) REFERENCES `model_usage`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `theses` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`security_id` text NOT NULL,
	`opened_round_id` text NOT NULL,
	`thesis` text NOT NULL,
	`counter_thesis` text NOT NULL,
	`invalidation_json` text NOT NULL,
	`horizon` text NOT NULL,
	`fair_value_low_e4` integer,
	`fair_value_high_e4` integer,
	`research_report_id` text,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`opened_round_id`) REFERENCES `decision_rounds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`research_report_id`) REFERENCES `research_reports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `thesis_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`thesis_id` text NOT NULL,
	`round_id` text NOT NULL,
	`status` text NOT NULL,
	`note` text NOT NULL,
	FOREIGN KEY (`thesis_id`) REFERENCES `theses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`round_id`) REFERENCES `decision_rounds`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `portfolios` ADD `info_mode` text;--> statement-breakpoint
ALTER TABLE `portfolios` ADD `control_portfolio_id` text;--> statement-breakpoint
ALTER TABLE `portfolios` ADD `ai_config_json` text;