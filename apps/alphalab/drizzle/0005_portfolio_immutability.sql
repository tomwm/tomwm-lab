-- Append-only portfolio tables (see 0001_immutability.sql). portfolio_values is derived and may be rebuilt.
CREATE TRIGGER decision_rounds_no_update BEFORE UPDATE ON decision_rounds BEGIN SELECT RAISE(ABORT, 'decision_rounds is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER decision_rounds_no_delete BEFORE DELETE ON decision_rounds BEGIN SELECT RAISE(ABORT, 'decision_rounds is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER decisions_no_update BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT, 'decisions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER decisions_no_delete BEFORE DELETE ON decisions BEGIN SELECT RAISE(ABORT, 'decisions is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER orders_no_update BEFORE UPDATE ON orders BEGIN SELECT RAISE(ABORT, 'orders is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER orders_no_delete BEFORE DELETE ON orders BEGIN SELECT RAISE(ABORT, 'orders is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER order_events_no_update BEFORE UPDATE ON order_events BEGIN SELECT RAISE(ABORT, 'order_events is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER order_events_no_delete BEFORE DELETE ON order_events BEGIN SELECT RAISE(ABORT, 'order_events is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER fills_no_update BEFORE UPDATE ON fills BEGIN SELECT RAISE(ABORT, 'fills is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER fills_no_delete BEFORE DELETE ON fills BEGIN SELECT RAISE(ABORT, 'fills is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER cash_ledger_no_update BEFORE UPDATE ON cash_ledger BEGIN SELECT RAISE(ABORT, 'cash_ledger is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER cash_ledger_no_delete BEFORE DELETE ON cash_ledger BEGIN SELECT RAISE(ABORT, 'cash_ledger is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER position_ledger_no_update BEFORE UPDATE ON position_ledger BEGIN SELECT RAISE(ABORT, 'position_ledger is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER position_ledger_no_delete BEFORE DELETE ON position_ledger BEGIN SELECT RAISE(ABORT, 'position_ledger is immutable'); END;
