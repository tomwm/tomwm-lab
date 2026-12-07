# AlphaLab — Proposed database schema

Turso / libSQL (SQLite dialect), managed with Drizzle migrations. Proposed
2026-12-06, not yet built. Column lists show the important fields, not every
timestamp.

## Conventions

* **Ids.** Text ids with a type prefix (`sec_…`, `pf_…`, `ord_…`). Ids that
  must stop duplicates are **deterministic** (built from their natural key);
  everything else uses a nanoid.
* **Securities, not tickers.** `security_id` is stable; tickers live in
  `security_identifiers` with validity dates, because tickers change.
* **Money.** SQLite has no decimal type, so amounts are **INTEGER in
  ten-thousandths of the currency unit** (`amount_e4`; £1.2345 = 12345).
  Exception (Phase 1): reported financial facts are REAL in whole units.
  XBRL values are integers or short decimals that a double holds exactly, and
  the largest US balance sheets would overflow JavaScript's safe integers at
  e4 precision.
  Share quantities are INTEGER millionths (`qty_e6`). FX rates are INTEGER
  `rate_e10`. Every money column has a sibling `currency`; ledgers also
  store `amount_gbp_e4` and the `fx_rate_id` used.
* **Missing ≠ zero.** Values are nullable; a NULL always means "not known".
  A `quality` column (`ok`, `estimated`, `stale`, `suspect`, `missing`)
  says why.
* **Provenance on every fact:** `source`, `source_ref` (URL or accession
  number), `retrieved_at`, `period_end`, `filed_at` (when it became public;
  nullable when the source does not say), `currency`, `quality`.
* **Point in time.** Facts are never updated. A restatement is a new row
  with a later `filed_at`. "As of date D" means: `filed_at < D` (strictly:
  EDGAR dates evening filings with that day, after our snapshot), and per
  `(tag, period)` the latest such row.
* **Immutability.** Tables marked 🔒 get `BEFORE UPDATE` and
  `BEFORE DELETE` triggers that `RAISE(ABORT)`. Corrections are new rows that
  reference the row they correct.

## Financial data

| Table | Key columns | Notes |
|---|---|---|
| `exchanges` | `id` (MIC), name, country, currency, timezone, open/close local times | |
| `exchange_holidays` | exchange_id, date, kind (closed / half-day) | Seeded per year |
| `companies` | `id`, name, country, cik (US), lei, sic, sector, industry, sector_source, sector_as_of | |
| `securities` | `id`, company_id, exchange_id, currency, kind (equity / etf), isin, status (active / delisted), delisted_at | |
| `security_identifiers` | security_id, scheme (ticker / yahoo / eodhd / figi), value, valid_from, valid_to | |
| `universes` | `id`, name | e.g. "US large cap" |
| `universe_versions` 🔒 | `id`, universe_id, version, rules_json, created_at, content_hash | Frozen membership list per version |
| `universe_members` 🔒 | universe_version_id, security_id | |
| `index_membership` | index_code, security_id, from_date, to_date, source | Where available (not free for history) |
| `price_bars` | security_id, date, open/high/low/close_e4, volume, **raw (unadjusted)**, source, retrieved_at, quality | PK (security_id, date, source). Adjustments are applied from `corporate_actions`, never stored in prices |
| `corporate_actions` | id, security_id, kind (split / dividend / spinoff / delisting / merger), ex_date, pay_date, ratio_num/den, amount_e4, currency, source, retrieved_at | |
| `fx_rates` | id, base, quote, date, rate_e10, source, retrieved_at, quality | GBP is the reporting currency |
| `interest_rates` | series (SONIA), date, rate_bp_e4, source | |
| `financial_facts` | id, security_id/company_id, concept (our canonical name), source_concept (e.g. `us-gaap:Revenues`), period_start, period_end, period_type (FY / Q / TTM), fiscal_year, fiscal_period, value_e4, unit, currency, **filed_at**, form, accession, source, retrieved_at, quality, restates_fact_id | Append-only. Covers statements, share counts, dividends paid, buybacks |
| `source_documents` | id, company_id, kind (10-K / 10-Q / 8-K / annual report / announcement / news), title, url, published_at, retrieved_at, content_hash, text_blob_ref, source | Body text stored compressed or in blob storage if large |
| `market_snapshots` 🔒 | `id`, as_of, universe_version_id, content_hash, built_at, stats_json | The frozen inputs for one decision round |
| `snapshot_metrics` 🔒 | snapshot_id, security_id, metric, value_e4 (nullable), quality, inputs_json | Every engine metric for every security at that snapshot; feeds the explorer |
| `valuation_estimates` 🔒 | id, snapshot_id, security_id, model (dcf_fcf / owner_earnings / reverse_dcf / multiples / comps / ddm), scenario (pess / base / opt), value_per_share_e4, currency, assumptions_json | |

## Experiment design

| Table | Key columns | Notes |
|---|---|---|
| `experiments` | `id`, name, status (draft / frozen / live / paused / ended), start_at, planned_end_at, reporting_currency, starting_capital_e4, hypotheses_json, frozen_at | Frozen experiments can't change their config |
| `experiment_configs` 🔒 | id, experiment_id, version, constraints_json, costs_json, schedule_json, budget_json, content_hash | |
| `philosophies` | `id` (buffett / graham / …), name, description | |
| `strategy_versions` 🔒 | `id` (e.g. `buffett-quant@1`), philosophy_id, kind (quant / ai / adaptive / frozen-ai), version, parent_id, quant_config_json, prompt_config_id, model_config_id, info_mode (structured / full), content_hash, created_at, created_by (human / evaluator), approved_at | Never edited; a change is a new version |
| `prompt_configs` 🔒 | id, name, version, system_prompt, templates_json, content_hash | |
| `model_configs` 🔒 | id, provider, model_id, params_json (temperature, max tokens), role (research / decision / evaluation) | |
| `pairs` | `id`, experiment_id, philosophy_id, control_portfolio_id, treatment_portfolio_id, condition (structured / full / model-x / adaptive-vs-frozen) | A triad is two pairs sharing one control |
| `branches` 🔒 | id, parent_portfolio_id, child_portfolio_id, branched_at, inherited_state_json, reason | |
| `benchmarks` | `id`, name, security_id (accumulating ETF) or series (SONIA), ter_bp, region | |

## Portfolios and decisions

**Built in Phase 3 (2026-12-07)** as `experiments`, `portfolios`,
`decision_rounds`, `decisions`, `orders`, `order_events`, `fills`,
`cash_ledger`, `position_ledger` (all 🔒 except the first two) and the
derived `portfolio_values`. Differences from the proposal below:

* Money in the ledgers is GBP e4 with the local amount and FX rate
  alongside; fills keep the session's open, the fill price, spread and
  slippage in basis points, and each fee.
* Shares are fractional (e6), so a £5,000 position in a $1,000 share is
  still 5% of the book. UK brokers offer fractional US shares.
* Dividends are credited on the **ex-date**: Yahoo gives no pay date. Cash
  arrives a few weeks early, identically for every portfolio.
* SONIA is credited every calendar day on the previous day's closing cash,
  at the latest rate published before that day.
* Orders carry a GBP target (buys, trims) or sell everything held (full
  sells), so a split between decision and fill can't leave a wrong
  quantity.
* A fill refused for a bad price waits one session, then is cancelled with
  its reason in `order_events`.
* Recommendations aren't stored separately: the quant arm's
  recommendation *is* its decision (`decisions`); AI arms get their own
  tables in Phase 4.

Proposal as written:

| Table | Key columns | Notes |
|---|---|---|
| `portfolios` | `id`, experiment_id, name, category (passive / quant / ai / adaptive), strategy_version_id, benchmark_id, status, started_at, starting_capital_e4 | |
| `decision_rounds` 🔒 | `id` = `{experiment}:{philosophy}:{as_of}`, kind (weekly / event / monthly), snapshot_id, status, skipped_reason | The unit both arms share |
| `quant_rankings` 🔒 | round_id, strategy_version_id, security_id, eligible, failed_rules_json, factor_scores_json, total_score_e4, rank | Portfolio-independent |
| `quant_recommendations` 🔒 | id, round_id, **for_portfolio_id**, security_id, action, target_weight_e4, rule_ids_json, sizing_calc_json | One set per book (see ARCHITECTURE §5.1) |
| `research_reports` 🔒 | id, security_id, snapshot_id, model_config_id, prompt_config_id, info_mode, report_json (validated), recommendation, confidence, fair_value_low/high_e4, source_refs_json, usage_id | Shared cache |
| `ai_decisions` 🔒 | id, round_id, portfolio_id, model_config_id, request_hash, response_json (validated), valid, retry_count, usage_id | |
| `ai_interventions` 🔒 | id, round_id, portfolio_id, kind (selection / rejection / allocation / timing / retention / exit / valuation / risk), quant_rec_id, ai_decision_id, security_id, rationale, evidence_json, expected_benefit, risks, confidence | |
| `counterfactuals` 🔒 | id, intervention_id, shadow_orders_json, ref_fill_price_e4, horizon_days | |
| `counterfactual_outcomes` | counterfactual_id, horizon_days, evaluated_at, actual_value_gbp_e4, shadow_value_gbp_e4, diff_gbp_e4 | Written once per horizon |
| `theses` 🔒 | id, portfolio_id, security_id, opened_round_id, thesis, counter_thesis, invalidation_json, horizon, fair_value_range | Reviews append to `thesis_reviews` 🔒 |
| `decisions` (journal) 🔒 | id, portfolio_id, pair_id, round_id, strategy_version_id, decided_at, snapshot_id, security_id, action, proposed_qty/weight, metrics_json, valuation_range, risks, source_refs_json, quant_rec_id, ai_decision_id, rationale | One row per decision including "hold" |
| `orders` 🔒 | `id` = `{round}:{portfolio}:{security}:{side}`, decision_id, side, qty_e6 or target_value_e4, status_events in `order_events` 🔒 | Unique id blocks double execution |
| `fills` 🔒 | order_id (unique), filled_at, price_e4, currency, qty_e6, spread_e4, slippage_e4, fees_e4, stamp_duty_e4, fx_rate_id, fx_fee_e4, gross_gbp_e4, net_gbp_e4 | |
| `cash_ledger` 🔒 | id, portfolio_id, at, kind (deposit / trade / fee / dividend / withholding / interest / fx), amount_e4, currency, amount_gbp_e4, fx_rate_id, ref_id | Sum = cash balance, always |
| `position_ledger` 🔒 | id, portfolio_id, security_id, at, qty_delta_e6, kind (trade / split / delisting), ref_id | Sum = holdings |
| `portfolio_snapshots` | portfolio_id, date, cash_gbp_e4, holdings_value_gbp_e4, total_gbp_e4, holdings_json, ledger_hash | **Derived**; can be rebuilt from ledgers + prices, and a test does exactly that |

### Phase 4 as built

* `portfolios` gains `info_mode` (structured / full), `control_portfolio_id`
  and `ai_config_json` (the frozen AI config and its hash). There is no
  separate `model_configs` table: the config on the portfolio is the pin.
* `quant_recommendations` holds only `quant_rec[A]` (AI books). The quant
  book's own recommendations are its `decisions`.
* AI decisions use the same `decisions` journal and `orders` as the quant,
  with reasons `AI_agrees`, `AI_differs`, `AI_no_decision`, `V_drift_trim`,
  `V_adjusted`; the AI's rationale is in `detail_json`.
* `ai_interventions.kind` covers selection, rejection, allocation, timing,
  retention and exit; valuation and risk are in `grounds_json`, not kinds.
* `counterfactuals` stores the trade difference and reference session; the
  reference open is only known later, so it lives in
  `counterfactual_outcomes` (with GBP and cash returns).
* `cost_allocations` stores each portfolio's GBP share as well as the rule.
* New operational tables: `documents` (filing sections) and
  `ai_round_state` (resumable batch progress). `theses` and
  `thesis_reviews` as planned. Triggers in `drizzle/0007`.

## Evaluation

| Table | Key columns |
|---|---|
| `performance_metrics` | portfolio_id, as_of, window, twr, total_return, vol, sharpe, sortino, max_dd, beta, tracking_error, turnover, dividends_gbp, costs_gbp |
| `pair_evaluations` | pair_id, as_of, return_diff, risk_adj_diff, dd_diff, overlap, n_interventions, gross_value_added_gbp, ai_cost_gbp, net_value_added_gbp, ci_low, ci_high, n_weeks |
| `intervention_outcomes` | intervention_id, horizon, outcome (helped / hurt / neutral), magnitude_gbp |
| `evaluation_reports` 🔒 | id, kind (weekly / monthly / strategy), period, body_md, data_json, model_config_id |
| `model_usage` 🔒 | id, provider, model_id, purpose, input_tokens, output_tokens, cached_tokens, batch, cost_usd_e4, cost_gbp_e4, at |
| `cost_allocations` 🔒 | usage_id, portfolio_id, share_e4, rule |

## Operations

| Table | Key columns |
|---|---|
| `job_runs` | id = `{job}:{as_of}`, status, started_at, finished_at, attempts, log_summary, error |
| `ingestion_events` | id, provider, dataset, started_at, rows_in, rows_rejected, quality_summary_json |
| `system_events` | id, at, level, kind, message, ref |
| `settings` | key, value_json, updated_at (includes `paused`) |
| `notifications` | id, at, kind, title, body, read_at |
| `saved_screens` | id, name, filters_json |
