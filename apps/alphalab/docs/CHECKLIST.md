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
- [x] Source documents (filing text) for the full-information AI arm (Phase 4): 10-K, 10-Q and 8-K sections from EDGAR
- [x] Exchange seed data
- [x] Exchange holiday calendars (Phase 3): US and UK rules, matching every bar since 2012 / 2019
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
- [x] Valuation models: FCF DCF (three scenarios), owner-earnings value, reverse DCF (engine v3 snapshot)
- [ ] Historical multiples (P/E, EV/EBIT vs own 5-year history), deferred: not used by v1 rules
- [x] Strategy config schema (Zod) and hashing (`src/engine/strategy/config.ts`, `src/strategies/buffett-quant@1.json`)
- [x] Screen, score, rank, tie-break (`rank.ts`); strategy_versions, ranking_runs, quant_rankings (immutable)
- [x] Portfolio construction and recommendations per book (`recommend.ts`)
- [x] Reproducibility tests (ranking hash independent of input order; snapshot rebuild identical; rank job refuses a different rerun)
- [x] Strategy page and valuation panel on the company page
- [x] Trial run on the 2026-12-04 snapshot (BUFFETT_QUANT.md §9)
- [x] Tom reviewed the trial run (D10: keep E5); **`buffett-quant@1` frozen** and its 2026-12-04 ranking stored

## Phase 3 — Execution and benchmarks
- [x] Exchange calendar and next-open logic (`src/engine/calendar.ts`)
- [x] Execution engine: spreads, slippage, fees, stamp duty, FX, liquidity cap, invalid-price guard (`src/engine/execution.ts`)
- [x] Idempotent orders; double-execution test
- [x] Cash and position ledgers; ledger-replay reconciliation (test, and `npm run job -- reconcile`)
- [x] Dividends, withholding, splits, delistings; reconciliation tests (no delisting has happened yet in real data)
- [x] SONIA on cash, every calendar day
- [x] Benchmark portfolios: VUAG, VWRP, cash
- [x] Performance and risk metrics (`src/engine/performance.ts`)
- [x] Portfolios page and portfolio page with charts
- [x] Engine v6 share-count and split fixes found by the dry run; `buffett-quant@2` frozen (D11)
- [x] Dry run 2 Oct – 4 Dec 2026 on `buffett-quant@2`, reconciled
- [ ] Exxon's history under its old CIK (new holding company CIK has two 10-Qs only)
- [ ] Start the live experiment (needs the worker repo, or a local daily run)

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
