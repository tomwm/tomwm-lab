CREATE TABLE `cash_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`amount_gbp_e4` integer NOT NULL,
	`currency` text NOT NULL,
	`amount_local_e4` integer,
	`fx_rate` real,
	`ref_id` text,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cash_portfolio` ON `cash_ledger` (`portfolio_id`,`date`);--> statement-breakpoint
CREATE TABLE `decision_rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`experiment_id` text NOT NULL,
	`as_of` text NOT NULL,
	`snapshot_id` text,
	`execute_on` text NOT NULL,
	`summary_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`experiment_id`) REFERENCES `experiments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`snapshot_id`) REFERENCES `market_snapshots`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `decisions` (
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
CREATE INDEX `decisions_portfolio` ON `decisions` (`portfolio_id`,`round_id`);--> statement-breakpoint
CREATE TABLE `experiments` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`start_date` text NOT NULL,
	`costs_json` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fills` (
	`order_id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`currency` text NOT NULL,
	`open_e4` integer NOT NULL,
	`price_e4` integer NOT NULL,
	`qty_e6` integer NOT NULL,
	`gross_local_e4` integer NOT NULL,
	`fx_rate` real NOT NULL,
	`gross_gbp_e4` integer NOT NULL,
	`spread_bp` real NOT NULL,
	`slippage_bp` real NOT NULL,
	`commission_gbp_e4` integer NOT NULL,
	`stamp_duty_gbp_e4` integer NOT NULL,
	`fx_fee_gbp_e4` integer NOT NULL,
	`net_gbp_e4` integer NOT NULL,
	`liquidity_cut` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `order_events` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`date` text NOT NULL,
	`status` text NOT NULL,
	`reason` text,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `orders` (
	`id` text PRIMARY KEY NOT NULL,
	`round_id` text NOT NULL,
	`portfolio_id` text NOT NULL,
	`security_id` text NOT NULL,
	`decision_id` text,
	`side` text NOT NULL,
	`target_gbp_e4` integer,
	`qty_e6` integer,
	`execute_on` text NOT NULL,
	FOREIGN KEY (`round_id`) REFERENCES `decision_rounds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`decision_id`) REFERENCES `decisions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `orders_execute` ON `orders` (`execute_on`);--> statement-breakpoint
CREATE TABLE `portfolio_values` (
	`portfolio_id` text NOT NULL,
	`date` text NOT NULL,
	`cash_gbp_e4` integer NOT NULL,
	`holdings_gbp_e4` integer NOT NULL,
	`total_gbp_e4` integer NOT NULL,
	`holdings_json` text NOT NULL,
	`stale` integer NOT NULL,
	PRIMARY KEY(`portfolio_id`, `date`),
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `portfolios` (
	`id` text PRIMARY KEY NOT NULL,
	`experiment_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`strategy_version_id` text,
	`benchmark_security_id` text,
	`starting_capital_e4` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`experiment_id`) REFERENCES `experiments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`strategy_version_id`) REFERENCES `strategy_versions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`benchmark_security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `position_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`portfolio_id` text NOT NULL,
	`security_id` text NOT NULL,
	`date` text NOT NULL,
	`qty_delta_e6` integer NOT NULL,
	`kind` text NOT NULL,
	`gbp_e4` integer,
	`ref_id` text,
	FOREIGN KEY (`portfolio_id`) REFERENCES `portfolios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`security_id`) REFERENCES `securities`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `pos_portfolio` ON `position_ledger` (`portfolio_id`,`date`);