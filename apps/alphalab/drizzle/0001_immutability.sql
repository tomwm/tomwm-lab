-- Append-only tables: rows can be inserted but never changed or removed.
-- Corrections are new rows. See docs/SCHEMA.md.
CREATE TRIGGER universe_versions_no_update BEFORE UPDATE ON universe_versions BEGIN SELECT RAISE(ABORT, 'universe_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER universe_versions_no_delete BEFORE DELETE ON universe_versions BEGIN SELECT RAISE(ABORT, 'universe_versions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER universe_members_no_update BEFORE UPDATE ON universe_members BEGIN SELECT RAISE(ABORT, 'universe_members is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER universe_members_no_delete BEFORE DELETE ON universe_members BEGIN SELECT RAISE(ABORT, 'universe_members is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER financial_facts_no_update BEFORE UPDATE ON financial_facts BEGIN SELECT RAISE(ABORT, 'financial_facts is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER financial_facts_no_delete BEFORE DELETE ON financial_facts BEGIN SELECT RAISE(ABORT, 'financial_facts is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER market_snapshots_no_update BEFORE UPDATE ON market_snapshots BEGIN SELECT RAISE(ABORT, 'market_snapshots is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER market_snapshots_no_delete BEFORE DELETE ON market_snapshots BEGIN SELECT RAISE(ABORT, 'market_snapshots is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER snapshot_metrics_no_update BEFORE UPDATE ON snapshot_metrics BEGIN SELECT RAISE(ABORT, 'snapshot_metrics is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER snapshot_metrics_no_delete BEFORE DELETE ON snapshot_metrics BEGIN SELECT RAISE(ABORT, 'snapshot_metrics is immutable'); END;
