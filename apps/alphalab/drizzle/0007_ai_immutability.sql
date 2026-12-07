-- Append-only AI tables (see 0001_immutability.sql). counterfactual_outcomes is written once per horizon by key; ai_round_state and documents are operational.
CREATE TRIGGER quant_recommendations_no_update BEFORE UPDATE ON quant_recommendations BEGIN SELECT RAISE(ABORT, 'quant_recommendations is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER quant_recommendations_no_delete BEFORE DELETE ON quant_recommendations BEGIN SELECT RAISE(ABORT, 'quant_recommendations is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER model_usage_no_update BEFORE UPDATE ON model_usage BEGIN SELECT RAISE(ABORT, 'model_usage is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER model_usage_no_delete BEFORE DELETE ON model_usage BEGIN SELECT RAISE(ABORT, 'model_usage is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER cost_allocations_no_update BEFORE UPDATE ON cost_allocations BEGIN SELECT RAISE(ABORT, 'cost_allocations is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER cost_allocations_no_delete BEFORE DELETE ON cost_allocations BEGIN SELECT RAISE(ABORT, 'cost_allocations is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER research_reports_no_update BEFORE UPDATE ON research_reports BEGIN SELECT RAISE(ABORT, 'research_reports is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER research_reports_no_delete BEFORE DELETE ON research_reports BEGIN SELECT RAISE(ABORT, 'research_reports is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER ai_decisions_no_update BEFORE UPDATE ON ai_decisions BEGIN SELECT RAISE(ABORT, 'ai_decisions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER ai_decisions_no_delete BEFORE DELETE ON ai_decisions BEGIN SELECT RAISE(ABORT, 'ai_decisions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER ai_interventions_no_update BEFORE UPDATE ON ai_interventions BEGIN SELECT RAISE(ABORT, 'ai_interventions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER ai_interventions_no_delete BEFORE DELETE ON ai_interventions BEGIN SELECT RAISE(ABORT, 'ai_interventions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER counterfactuals_no_update BEFORE UPDATE ON counterfactuals BEGIN SELECT RAISE(ABORT, 'counterfactuals is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER counterfactuals_no_delete BEFORE DELETE ON counterfactuals BEGIN SELECT RAISE(ABORT, 'counterfactuals is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER theses_no_update BEFORE UPDATE ON theses BEGIN SELECT RAISE(ABORT, 'theses is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER theses_no_delete BEFORE DELETE ON theses BEGIN SELECT RAISE(ABORT, 'theses is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER thesis_reviews_no_update BEFORE UPDATE ON thesis_reviews BEGIN SELECT RAISE(ABORT, 'thesis_reviews is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER thesis_reviews_no_delete BEFORE DELETE ON thesis_reviews BEGIN SELECT RAISE(ABORT, 'thesis_reviews is immutable'); END;
