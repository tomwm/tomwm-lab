-- Append-only strategy tables (see 0001_immutability.sql).
CREATE TRIGGER strategy_versions_no_update BEFORE UPDATE ON strategy_versions BEGIN SELECT RAISE(ABORT, 'strategy_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER strategy_versions_no_delete BEFORE DELETE ON strategy_versions BEGIN SELECT RAISE(ABORT, 'strategy_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER ranking_runs_no_update BEFORE UPDATE ON ranking_runs BEGIN SELECT RAISE(ABORT, 'ranking_runs is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER ranking_runs_no_delete BEFORE DELETE ON ranking_runs BEGIN SELECT RAISE(ABORT, 'ranking_runs is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER quant_rankings_no_update BEFORE UPDATE ON quant_rankings BEGIN SELECT RAISE(ABORT, 'quant_rankings is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER quant_rankings_no_delete BEFORE DELETE ON quant_rankings BEGIN SELECT RAISE(ABORT, 'quant_rankings is immutable'); END;
