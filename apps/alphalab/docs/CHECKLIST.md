# AlphaLab — Implementation checklist

Tick items as they land. Phase plan and reasons are in
[ARCHITECTURE.md §6](ARCHITECTURE.md).

## Phase 0 — Plan
- [x] Inspect the repo and reusable patterns
- [x] Check data provider coverage, licensing and cost
- [x] Spec, architecture, schema, Buffett Quant draft, decisions list
- [x] Tom decides D1, D3, D4, D7, D8 (2026-12-06)
- [x] Tom decides D5 (EDGAR contact, 2026-12-06)
- [x] Tom decides D2 (private worker repo) and D6 (Buffett Quant v1 approved), 2026-12-06

## Phase 1 — Foundation
- [x] `apps/alphalab` Next.js app, excluded from the root workspace
- [x] Passcode middleware, `basePath` on Vercel
- [ ] Root `vercel.json` rewrite (when the Vercel project exists)
- [x] Drizzle schema and migrations; immutability triggers with tests
- [x] Provider modules: Yahoo chart (prices, splits, dividends, FX), SEC companyfacts + daily index, BoE SONIA
- [ ] Source documents (filing text) for the full-information AI arm (Phase 4)
- [x] Exchange seed data
- [ ] Exchange holiday calendars (Phase 3, needed for execution)
- [x] Universe v1 build and freeze (`us-large@1`, 515 companies)
- [x] EDGAR ingestion (`companyfacts`, daily filing index) with `filed_at`
- [x] Price ingestion (raw prices, dividends, splits, GBP/USD) from the Yahoo chart endpoint
- [x] SONIA ingestion
- [x] Data quality flags and freshness indicators (health page)
- [x] Metric library with unit tests
- [ ] Hand-check metrics against filings for 20 companies
- [x] Snapshot builder with content hash; "no future data" test; rebuild of 2026-12-04 verified identical
- [x] First real snapshot (2026-12-04, engine v2): 350 of 409 non-financial companies have every key input
- [x] Market explorer, company page and data-health page
- [ ] Worker repo (`tomwm/alphalab-worker`, private) from `worker/` templates
- [ ] Turso database + Vercel project + secrets
- [ ] Nightly backup job

## Phase 2 — Buffett Quant
- [ ] Valuation models: FCF DCF, owner-earnings DCF, reverse DCF, historical multiples
- [ ] Strategy config schema (Zod) and hashing
- [ ] Screen, score, rank, tie-break
- [ ] Portfolio construction and recommendations per book
- [ ] Reproducibility test (same inputs → identical output hash)
- [ ] Run on the current snapshot, review with Tom, **freeze `buffett-quant@1`**

## Phase 3 — Execution and benchmarks
- [ ] Exchange calendar and next-open logic
- [ ] Execution engine: spreads, slippage, fees, stamp duty, FX, liquidity cap, invalid-price guard
- [ ] Idempotent orders; double-execution test
- [ ] Cash and position ledgers; ledger-replay reconciliation test
- [ ] Dividends, withholding, splits, delistings; reconciliation tests
- [ ] SONIA on cash
- [ ] Benchmark portfolios
- [ ] Performance and risk metrics
- [ ] Portfolio page and charts

## Phase 4 — Buffett triad (MVP)
- [ ] AI provider interface + Anthropic adapter, batch support, usage logging
- [ ] Shared research cache and research report schema
- [ ] Decision request and response schemas; untrusted-content handling
- [ ] Constraint validator; "AI can't breach limits" tests
- [ ] Intervention classifier
- [ ] Shadow book and 30/90/180-day outcomes
- [ ] Theses and decision journal
- [ ] Budget cap with whole-round skip
- [ ] Global pause switch
- [ ] Weekly round job end to end; "quant arm makes no LLM calls" test
- [ ] Matched-pair page, overview page, journal page
- [ ] Weekly report
- [ ] Two unattended weeks on live data
- [ ] All SPEC §29 validation tests passing

## Phase 5 onward
- [ ] Graham, Growth, Contrarian, Momentum triads
- [ ] Leaderboard, attribution page, cost controls
- [ ] Adaptive and frozen AI, evaluator, versioned branching, strategy lab, monthly report
- [ ] Quant backtests (exploratory)
- [ ] Freeze, record hypotheses, start the six-month experiment
