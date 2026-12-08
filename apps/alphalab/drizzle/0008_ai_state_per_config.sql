-- AI round state per round and AI config (D17). Existing rows belong to the single config their experiment ran.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_ai_round_state` (
	`round_id` text NOT NULL,
	`ai_config_id` text NOT NULL,
	`status` text NOT NULL,
	`research_handle` text,
	`decision_handle` text,
	`message` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`round_id`, `ai_config_id`),
	FOREIGN KEY (`round_id`) REFERENCES `decision_rounds`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_ai_round_state`("round_id", "ai_config_id", "status", "research_handle", "decision_handle", "message", "updated_at") SELECT st."round_id", coalesce((SELECT json_extract(p.ai_config_json, '$.config.id') FROM decision_rounds r JOIN portfolios p ON p.experiment_id = r.experiment_id AND p.category = 'ai' WHERE r.id = st.round_id ORDER BY p.id LIMIT 1), ''), st."status", st."research_handle", st."decision_handle", st."message", st."updated_at" FROM `ai_round_state` st;--> statement-breakpoint
DROP TABLE `ai_round_state`;--> statement-breakpoint
ALTER TABLE `__new_ai_round_state` RENAME TO `ai_round_state`;--> statement-breakpoint
PRAGMA foreign_keys=ON;