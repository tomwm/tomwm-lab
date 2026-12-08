// AlphaLab database schema, Phase 1 (financial foundation).
// Design notes and the tables still to come are in docs/SCHEMA.md.
//
// Conventions:
// * Prices are INTEGER ten-thousandths of the currency unit (`*_e4`), so
//   ledger arithmetic later on is exact.
// * Reported financial facts are REAL in whole units: XBRL values are
//   integers (or short decimals like EPS) well inside the range a double holds
//   exactly, and the largest US balance sheets would overflow JS integers at
//   e4 precision.
// * NULL always means "not known". It is never used for zero.
// * Tables marked IMMUTABLE get UPDATE/DELETE-blocking triggers in the
//   custom migration (drizzle/0001_immutability.sql).

import { sqliteTable, text, integer, real, primaryKey, index, uniqueIndex } from "drizzle-orm/sqlite-core";

const now = () => new Date().toISOString();

// ---------------------------------------------------------------- reference

export const exchanges = sqliteTable("exchanges", {
  id: text("id").primaryKey(), // MIC, e.g. XNYS
  name: text("name").notNull(),
  country: text("country").notNull(),
  currency: text("currency").notNull(),
  timezone: text("timezone").notNull(),
  opens: text("opens").notNull(), // local HH:MM
  closes: text("closes").notNull(),
});

export const companies = sqliteTable(
  "companies",
  {
    id: text("id").primaryKey(), // co_<cik> for US filers
    name: text("name").notNull(),
    country: text("country").notNull(),
    cik: text("cik"), // 10-digit, zero-padded
    sic: text("sic"),
    sector: text("sector"), // GICS sector name
    industry: text("industry"), // GICS sub-industry
    sectorSource: text("sector_source"),
    sectorAsOf: text("sector_as_of"),
  },
  (t) => [uniqueIndex("companies_cik").on(t.cik)],
);

export const securities = sqliteTable(
  "securities",
  {
    id: text("id").primaryKey(), // sec_<ticker as first listed>; never reused
    companyId: text("company_id").references(() => companies.id), // null for ETFs
    exchangeId: text("exchange_id").references(() => exchanges.id),
    currency: text("currency").notNull(),
    kind: text("kind", { enum: ["equity", "etf", "fx"] }).notNull(),
    name: text("name").notNull(),
    status: text("status", { enum: ["active", "delisted"] }).notNull().default("active"),
    delistedAt: text("delisted_at"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("securities_company").on(t.companyId)],
);

export const securityIdentifiers = sqliteTable(
  "security_identifiers",
  {
    securityId: text("security_id").notNull().references(() => securities.id),
    scheme: text("scheme", { enum: ["ticker", "yahoo"] }).notNull(),
    value: text("value").notNull(),
    validFrom: text("valid_from").notNull(),
    validTo: text("valid_to"),
  },
  (t) => [primaryKey({ columns: [t.securityId, t.scheme, t.validFrom] }), index("ident_lookup").on(t.scheme, t.value)],
);

// ---------------------------------------------------------------- universes

export const universes = sqliteTable("universes", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
});

/** IMMUTABLE. A frozen membership list. */
export const universeVersions = sqliteTable("universe_versions", {
  id: text("id").primaryKey(), // e.g. us-large@1
  universeId: text("universe_id").notNull().references(() => universes.id),
  version: integer("version").notNull(),
  rulesJson: text("rules_json").notNull(),
  sourcesJson: text("sources_json").notNull(),
  memberCount: integer("member_count").notNull(),
  contentHash: text("content_hash").notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

/** IMMUTABLE. */
export const universeMembers = sqliteTable(
  "universe_members",
  {
    universeVersionId: text("universe_version_id").notNull().references(() => universeVersions.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    indexes: text("indexes").notNull(), // e.g. "SP500,NDX"
  },
  (t) => [primaryKey({ columns: [t.universeVersionId, t.securityId] })],
);

// ---------------------------------------------------------------- market data

/** Daily bars, raw (not adjusted for later splits or dividends). */
export const priceBars = sqliteTable(
  "price_bars",
  {
    securityId: text("security_id").notNull().references(() => securities.id),
    date: text("date").notNull(), // exchange-local trading date
    openE4: integer("open_e4"),
    highE4: integer("high_e4"),
    lowE4: integer("low_e4"),
    closeE4: integer("close_e4"),
    volume: integer("volume"),
    currency: text("currency").notNull(),
    source: text("source").notNull(),
    retrievedAt: text("retrieved_at").notNull(),
    quality: text("quality", { enum: ["ok", "suspect", "missing"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.securityId, t.date, t.source] }), index("bars_date").on(t.date)],
);

export const corporateActions = sqliteTable(
  "corporate_actions",
  {
    id: text("id").primaryKey(), // ca_<security>_<kind>_<exdate>
    securityId: text("security_id").notNull().references(() => securities.id),
    kind: text("kind", { enum: ["split", "dividend", "delisting"] }).notNull(),
    exDate: text("ex_date").notNull(),
    payDate: text("pay_date"), // not provided by Yahoo
    ratioNum: real("ratio_num"), // split: new shares per ...
    ratioDen: real("ratio_den"), // ... old shares
    amountE4: integer("amount_e4"), // dividend per share, raw
    currency: text("currency"),
    source: text("source").notNull(),
    retrievedAt: text("retrieved_at").notNull(),
  },
  (t) => [index("ca_security").on(t.securityId, t.exDate)],
);

/** Units of `quote` per one `base`, e.g. base GBP quote USD = 1.27. */
export const fxRates = sqliteTable(
  "fx_rates",
  {
    base: text("base").notNull(),
    quote: text("quote").notNull(),
    date: text("date").notNull(),
    rate: real("rate").notNull(),
    source: text("source").notNull(),
    retrievedAt: text("retrieved_at").notNull(),
    quality: text("quality", { enum: ["ok", "suspect"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.base, t.quote, t.date, t.source] })],
);

export const interestRates = sqliteTable(
  "interest_rates",
  {
    series: text("series").notNull(), // SONIA
    date: text("date").notNull(),
    ratePct: real("rate_pct").notNull(), // annual %, e.g. 4.7027
    source: text("source").notNull(),
    retrievedAt: text("retrieved_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.series, t.date] })],
);

/**
 * IMMUTABLE, append-only. One row per value as published in one filing.
 * A later filing that restates a period is another row with a later
 * `filed_at`; "as of t" reads the latest row with filed_at <= t.
 */
export const financialFacts = sqliteTable(
  "financial_facts",
  {
    id: text("id").primaryKey(), // ff_<cik>_<tag>_<unit>_<start>_<end>_<accn>
    companyId: text("company_id").notNull().references(() => companies.id),
    tag: text("tag").notNull(), // e.g. us-gaap:Revenues
    unit: text("unit").notNull(), // USD, shares, USD/shares
    periodStart: text("period_start"), // null for instants (balance sheet)
    periodEnd: text("period_end").notNull(),
    value: real("value").notNull(),
    form: text("form").notNull(), // 10-K, 10-Q, 10-K/A ...
    fiscalYear: integer("fiscal_year"), // fiscal year of the *filing*, as SEC reports it
    fiscalPeriod: text("fiscal_period"),
    accession: text("accession").notNull(),
    filedAt: text("filed_at").notNull(), // date the filing became public
    source: text("source").notNull(),
    retrievedAt: text("retrieved_at").notNull(),
  },
  (t) => [index("facts_company_tag").on(t.companyId, t.tag, t.periodEnd), index("facts_filed").on(t.companyId, t.filedAt)],
);

// ---------------------------------------------------------------- snapshots

/** IMMUTABLE. The frozen inputs for one as-of time. */
export const marketSnapshots = sqliteTable("market_snapshots", {
  id: text("id").primaryKey(), // snap_<universeVersion>_<asOf>
  asOf: text("as_of").notNull(), // ISO timestamp, UTC
  universeVersionId: text("universe_version_id").notNull().references(() => universeVersions.id),
  contentHash: text("content_hash").notNull(),
  statsJson: text("stats_json").notNull(),
  builtAt: text("built_at").notNull().$defaultFn(now),
});

/** IMMUTABLE. Every metric for every security at one snapshot. */
export const snapshotMetrics = sqliteTable(
  "snapshot_metrics",
  {
    snapshotId: text("snapshot_id").notNull().references(() => marketSnapshots.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    metric: text("metric").notNull(),
    value: real("value"), // null = not computable
    note: text("note"), // why null, or which fallback was used
  },
  (t) => [primaryKey({ columns: [t.snapshotId, t.securityId, t.metric] }), index("sm_metric").on(t.snapshotId, t.metric)],
);

// ---------------------------------------------------------------- strategies

/** IMMUTABLE. A frozen quantitative strategy config; a change is a new version. */
export const strategyVersions = sqliteTable("strategy_versions", {
  id: text("id").primaryKey(), // e.g. buffett-quant@1
  philosophy: text("philosophy").notNull(),
  name: text("name").notNull(),
  engineVersion: integer("engine_version").notNull(),
  configJson: text("config_json").notNull(),
  configHash: text("config_hash").notNull(),
  frozenAt: text("frozen_at").notNull().$defaultFn(now),
});

/** IMMUTABLE. One strategy version applied to one snapshot. */
export const rankingRuns = sqliteTable(
  "ranking_runs",
  {
    id: text("id").primaryKey(), // rank_<strategy>_<snapshot>
    strategyVersionId: text("strategy_version_id").notNull().references(() => strategyVersions.id),
    snapshotId: text("snapshot_id").notNull().references(() => marketSnapshots.id),
    contentHash: text("content_hash").notNull(),
    funnelJson: text("funnel_json").notNull(),
    builtAt: text("built_at").notNull().$defaultFn(now),
  },
  (t) => [uniqueIndex("ranking_runs_unique").on(t.strategyVersionId, t.snapshotId)],
);

/** IMMUTABLE. Every security's gates, scores and ranks in one ranking run. */
export const quantRankings = sqliteTable(
  "quant_rankings",
  {
    rankingRunId: text("ranking_run_id").notNull().references(() => rankingRuns.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    eligible: integer("eligible", { mode: "boolean" }).notNull(),
    rank: integer("rank"), // among eligible (buy list)
    holdRank: integer("hold_rank"), // among those passing the hold gates
    totalScore: real("total_score"),
    failed: text("failed"), // comma-separated gate ids
    detailJson: text("detail_json").notNull(), // gates with branches, factors, percentiles
  },
  (t) => [primaryKey({ columns: [t.rankingRunId, t.securityId] }), index("qr_rank").on(t.rankingRunId, t.rank)],
);

// ---------------------------------------------------------------- portfolios (Phase 3)
// Money is INTEGER e4 in GBP unless a column says `local`; quantities are
// INTEGER e6 (fractional shares). Ledgers are append-only: a balance is
// always the sum of its ledger, and portfolio_values can be rebuilt from the
// ledgers plus prices (a test does exactly that).

/** An experiment: a set of portfolios started together under one cost model. */
export const experiments = sqliteTable("experiments", {
  id: text("id").primaryKey(), // e.g. live-2027-01 or dry-run-2026-10-02
  name: text("name").notNull(),
  kind: text("kind", { enum: ["live", "dry_run"] }).notNull(),
  startDate: text("start_date").notNull(), // first decision round's as-of date (a Friday)
  costsJson: text("costs_json").notNull(), // ExecutionCosts, frozen with the experiment
  createdAt: text("created_at").notNull().$defaultFn(now),
});

export const portfolios = sqliteTable("portfolios", {
  id: text("id").primaryKey(), // pf_<experiment>_<slug>
  experimentId: text("experiment_id").notNull().references(() => experiments.id),
  name: text("name").notNull(),
  category: text("category", { enum: ["passive", "quant", "ai", "adaptive"] }).notNull(),
  strategyVersionId: text("strategy_version_id").references(() => strategyVersions.id),
  /** Passive portfolios: the fund held (null = cash at SONIA). */
  benchmarkSecurityId: text("benchmark_security_id").references(() => securities.id),
  startingCapitalE4: integer("starting_capital_e4").notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
  /** AI portfolios: what the arm may read (ARCHITECTURE §5.2). */
  infoMode: text("info_mode", { enum: ["structured", "full"] }),
  /** AI portfolios: the quant portfolio it is compared with. */
  controlPortfolioId: text("control_portfolio_id"),
  /** AI portfolios: the frozen AI config (model, prompts, shortlist) and its hash. */
  aiConfigJson: text("ai_config_json"),
});

/** IMMUTABLE. One weekly round for one experiment. */
export const decisionRounds = sqliteTable("decision_rounds", {
  id: text("id").primaryKey(), // round_<experiment>_<asOf>
  experimentId: text("experiment_id").notNull().references(() => experiments.id),
  asOf: text("as_of").notNull(),
  snapshotId: text("snapshot_id").references(() => marketSnapshots.id),
  /** First session after as-of on the US calendar: when orders fill. */
  executeOn: text("execute_on").notNull(),
  /** Per portfolio: skipped buys and why, cash estimate; plus the ranking run used. */
  summaryJson: text("summary_json").notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

/** IMMUTABLE. The journal: every decision, holds included. */
export const decisions = sqliteTable(
  "decisions",
  {
    id: text("id").primaryKey(), // dec_<round>_<portfolio>_<security>
    roundId: text("round_id").notNull().references(() => decisionRounds.id),
    portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    action: text("action", { enum: ["buy", "sell", "trim", "hold"] }).notNull(),
    reasons: text("reasons").notNull(), // comma-separated rule ids
    estimateGbpE4: integer("estimate_gbp_e4").notNull(), // signed estimate at the snapshot price
    detailJson: text("detail_json").notNull(), // rank, hold rank, out-of-band count, metrics used
  },
  (t) => [index("decisions_portfolio").on(t.portfolioId, t.roundId)],
);

/** IMMUTABLE. A deterministic id makes a second order for the same decision impossible. */
export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(), // ord_<round>_<portfolio>_<security>_<side>
    roundId: text("round_id").notNull().references(() => decisionRounds.id),
    portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    decisionId: text("decision_id").references(() => decisions.id),
    side: text("side", { enum: ["buy", "sell"] }).notNull(),
    /** Buys: GBP to spend including costs. Sells: null when qtyE6 is set. */
    targetGbpE4: integer("target_gbp_e4"),
    /** Sells: shares to sell (all, for a full sale). */
    qtyE6: integer("qty_e6"),
    executeOn: text("execute_on").notNull(),
  },
  (t) => [index("orders_execute").on(t.executeOn)],
);

/** IMMUTABLE. Status history; the latest event is the status. */
export const orderEvents = sqliteTable("order_events", {
  id: text("id").primaryKey(), // oe_<order>_<n>
  orderId: text("order_id").notNull().references(() => orders.id),
  date: text("date").notNull(),
  status: text("status", { enum: ["deferred", "filled", "cancelled"] }).notNull(),
  reason: text("reason"),
});

/** IMMUTABLE. At most one fill per order (primary key). */
export const fills = sqliteTable("fills", {
  orderId: text("order_id").primaryKey().references(() => orders.id),
  date: text("date").notNull(),
  currency: text("currency").notNull(),
  openE4: integer("open_e4").notNull(), // local, the session's open
  priceE4: integer("price_e4").notNull(), // local, open after spread and slippage
  qtyE6: integer("qty_e6").notNull(),
  grossLocalE4: integer("gross_local_e4").notNull(), // qty × price
  fxRate: real("fx_rate").notNull(), // local units per GBP (1 for GBP)
  grossGbpE4: integer("gross_gbp_e4").notNull(),
  spreadBp: real("spread_bp").notNull(),
  slippageBp: real("slippage_bp").notNull(),
  commissionGbpE4: integer("commission_gbp_e4").notNull(),
  stampDutyGbpE4: integer("stamp_duty_gbp_e4").notNull(),
  fxFeeGbpE4: integer("fx_fee_gbp_e4").notNull(),
  /** Cash effect: negative for buys (gross + costs), positive for sells (gross − costs). */
  netGbpE4: integer("net_gbp_e4").notNull(),
  liquidityCut: integer("liquidity_cut", { mode: "boolean" }).notNull(),
});

/** IMMUTABLE. Sum = cash. */
export const cashLedger = sqliteTable(
  "cash_ledger",
  {
    id: text("id").primaryKey(), // deterministic: cl_<portfolio>_<kind>_<ref>
    portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
    date: text("date").notNull(),
    kind: text("kind", { enum: ["deposit", "trade", "dividend", "withholding", "interest", "delisting"] }).notNull(),
    amountGbpE4: integer("amount_gbp_e4").notNull(),
    currency: text("currency").notNull(), // of the underlying flow
    amountLocalE4: integer("amount_local_e4"),
    fxRate: real("fx_rate"),
    refId: text("ref_id"), // order, corporate action, or date
  },
  (t) => [index("cash_portfolio").on(t.portfolioId, t.date)],
);

/** IMMUTABLE. Sum = holdings. */
export const positionLedger = sqliteTable(
  "position_ledger",
  {
    id: text("id").primaryKey(), // pl_<portfolio>_<kind>_<ref>
    portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    date: text("date").notNull(),
    qtyDeltaE6: integer("qty_delta_e6").notNull(),
    kind: text("kind", { enum: ["trade", "split", "delisting"] }).notNull(),
    /** Trades: GBP cost (buys, positive) or proceeds (sells, negative) incl. costs, for cost basis. */
    gbpE4: integer("gbp_e4"),
    refId: text("ref_id"),
  },
  (t) => [index("pos_portfolio").on(t.portfolioId, t.date)],
);

/** DERIVED, rebuildable: daily close valuation. */
export const portfolioValues = sqliteTable(
  "portfolio_values",
  {
    portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
    date: text("date").notNull(),
    cashGbpE4: integer("cash_gbp_e4").notNull(),
    holdingsGbpE4: integer("holdings_gbp_e4").notNull(),
    totalGbpE4: integer("total_gbp_e4").notNull(),
    holdingsJson: text("holdings_json").notNull(), // [{securityId, qtyE6, priceE4, fx, valueGbpE4}]
    stale: integer("stale", { mode: "boolean" }).notNull(), // a holding used an older close
  },
  (t) => [primaryKey({ columns: [t.portfolioId, t.date] })],
);

// ---------------------------------------------------------------- AI arms (Phase 4)

/**
 * Filing text for the full-information arm: sections of 10-Ks, 10-Qs and
 * 8-Ks from EDGAR. Visible to a round only if filed before its as-of date.
 */
export const documents = sqliteTable(
  "documents",
  {
    id: text("id").primaryKey(), // doc_<accession>
    companyId: text("company_id").notNull().references(() => companies.id),
    form: text("form").notNull(), // 10-K, 10-Q, 8-K
    filedAt: text("filed_at").notNull(), // date
    reportDate: text("report_date"),
    url: text("url").notNull(),
    /** {"business": "...", "risk": "...", "mdna": "...", "items": "2.02,9.01", "text": "..."}; each section truncated. */
    sectionsJson: text("sections_json").notNull(),
    chars: integer("chars").notNull(),
    retrievedAt: text("retrieved_at").notNull(),
  },
  (t) => [index("documents_company").on(t.companyId, t.filedAt)],
);

/**
 * IMMUTABLE. What the quant rules would do for a book they don't run: the AI
 * portfolios' holdings (quant_rec[A], ARCHITECTURE §5.1). The quant book's
 * own recommendations are its decisions.
 */
export const quantRecommendations = sqliteTable(
  "quant_recommendations",
  {
    id: text("id").primaryKey(), // qr_<round>_<portfolio>_<security>
    roundId: text("round_id").notNull().references(() => decisionRounds.id),
    portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    action: text("action", { enum: ["buy", "sell", "trim", "hold"] }).notNull(),
    reasons: text("reasons").notNull(),
    estimateGbpE4: integer("estimate_gbp_e4").notNull(),
    detailJson: text("detail_json").notNull(), // rank, hold rank, out-of-band count
  },
  (t) => [index("qr_portfolio").on(t.portfolioId, t.roundId)],
);

/** IMMUTABLE. One AI call's tokens and cost. */
export const modelUsage = sqliteTable(
  "model_usage",
  {
    id: text("id").primaryKey(), // mu_<custom id>_<attempt>
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    purpose: text("purpose", { enum: ["research", "decision"] }).notNull(),
    roundId: text("round_id"),
    batch: integer("batch", { mode: "boolean" }).notNull(),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    cacheReadTokens: integer("cache_read_tokens").notNull(),
    cacheWriteTokens: integer("cache_write_tokens").notNull(),
    costUsdE4: integer("cost_usd_e4").notNull(),
    costGbpE4: integer("cost_gbp_e4").notNull(),
    at: text("at").notNull().$defaultFn(now), // wall-clock: the money is real
  },
  (t) => [index("usage_at").on(t.at)],
);

/** IMMUTABLE. Who pays for a call: equal shares among the portfolios that used it. */
export const costAllocations = sqliteTable(
  "cost_allocations",
  {
    usageId: text("usage_id").notNull().references(() => modelUsage.id),
    portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
    shareE4: integer("share_e4").notNull(), // of 10,000
    costGbpE4: integer("cost_gbp_e4").notNull(),
    rule: text("rule").notNull(),
  },
  (t) => [primaryKey({ columns: [t.usageId, t.portfolioId] })],
);

/** IMMUTABLE. Shared research cache: one report per security, snapshot, model, prompt and information mode. */
export const researchReports = sqliteTable("research_reports", {
  id: text("id").primaryKey(), // rr_<snapshot>_<security>_<mode>_<config hash>
  securityId: text("security_id").notNull().references(() => securities.id),
  snapshotId: text("snapshot_id").notNull().references(() => marketSnapshots.id),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  infoMode: text("info_mode", { enum: ["structured", "full"] }).notNull(),
  valid: integer("valid", { mode: "boolean" }).notNull(),
  error: text("error"),
  reportJson: text("report_json"), // validated ResearchReport
  recommendation: text("recommendation"),
  confidence: real("confidence"),
  fairValueLowE4: integer("fair_value_low_e4"), // local currency per share
  fairValueHighE4: integer("fair_value_high_e4"),
  documentIdsJson: text("document_ids_json").notNull(), // what it read (full mode)
  usageId: text("usage_id").references(() => modelUsage.id),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

/** IMMUTABLE. The AI arm's decision document for one round. */
export const aiDecisions = sqliteTable("ai_decisions", {
  id: text("id").primaryKey(), // aid_<round>_<portfolio>
  roundId: text("round_id").notNull().references(() => decisionRounds.id),
  portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  requestHash: text("request_hash").notNull(),
  valid: integer("valid", { mode: "boolean" }).notNull(),
  retries: integer("retries").notNull(),
  error: text("error"),
  responseJson: text("response_json"), // validated DecisionDoc
  /** The validator's verdict: accepted, adjusted and rejected trades with reasons. */
  validationJson: text("validation_json"),
  usageIdsJson: text("usage_ids_json").notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

/** IMMUTABLE. Each way the AI's validated trades differ from quant_rec[A]. */
export const aiInterventions = sqliteTable(
  "ai_interventions",
  {
    id: text("id").primaryKey(), // aiv_<round>_<portfolio>_<security>
    roundId: text("round_id").notNull().references(() => decisionRounds.id),
    portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
    securityId: text("security_id").notNull().references(() => securities.id),
    aiDecisionId: text("ai_decision_id").notNull().references(() => aiDecisions.id),
    kind: text("kind", { enum: ["selection", "rejection", "allocation", "timing", "retention", "exit"] }).notNull(),
    /** Stated grounds: valuation, risk, quality, other. */
    groundsJson: text("grounds_json").notNull(),
    quantAction: text("quant_action").notNull(), // buy / sell / trim / hold / none
    aiAction: text("ai_action").notNull(),
    quantGbpE4: integer("quant_gbp_e4").notNull(), // signed trade estimates
    aiGbpE4: integer("ai_gbp_e4").notNull(),
    rationale: text("rationale").notNull(),
    evidenceJson: text("evidence_json").notNull(),
    expectedBenefit: text("expected_benefit").notNull(),
    risks: text("risks").notNull(),
    confidence: real("confidence").notNull(),
  },
  (t) => [index("aiv_portfolio").on(t.portfolioId, t.roundId)],
);

/**
 * IMMUTABLE. The shadow position for one intervention: the AI's trade minus
 * the quant trade, priced from the same open. Decision-level estimates;
 * never summed into portfolio returns.
 */
export const counterfactuals = sqliteTable("counterfactuals", {
  id: text("id").primaryKey(), // cf_<intervention>
  interventionId: text("intervention_id").notNull().references(() => aiInterventions.id),
  securityId: text("security_id").notNull().references(() => securities.id),
  refDate: text("ref_date").notNull(), // the execution session: returns run from its open
  diffGbpE4: integer("diff_gbp_e4").notNull(), // AI minus quant, signed
});

/** Written once per horizon, when the horizon date has prices. */
export const counterfactualOutcomes = sqliteTable(
  "counterfactual_outcomes",
  {
    counterfactualId: text("counterfactual_id").notNull().references(() => counterfactuals.id),
    horizonDays: integer("horizon_days").notNull(),
    evaluatedOn: text("evaluated_on").notNull(),
    refOpenE4: integer("ref_open_e4").notNull(), // local, the open on the reference session
    refFx: real("ref_fx").notNull(),
    securityReturn: real("security_return").notNull(), // GBP total return, dividends net of withholding
    cashReturn: real("cash_return").notNull(), // SONIA over the same days
    valueAddedGbpE4: integer("value_added_gbp_e4").notNull(),
  },
  (t) => [primaryKey({ columns: [t.counterfactualId, t.horizonDays] })],
);

/** IMMUTABLE. Why the AI owns something, and what would prove it wrong. */
export const theses = sqliteTable("theses", {
  id: text("id").primaryKey(), // th_<round>_<portfolio>_<security>
  portfolioId: text("portfolio_id").notNull().references(() => portfolios.id),
  securityId: text("security_id").notNull().references(() => securities.id),
  openedRoundId: text("opened_round_id").notNull().references(() => decisionRounds.id),
  thesis: text("thesis").notNull(),
  counterThesis: text("counter_thesis").notNull(),
  invalidationJson: text("invalidation_json").notNull(),
  horizon: text("horizon").notNull(),
  fairValueLowE4: integer("fair_value_low_e4"),
  fairValueHighE4: integer("fair_value_high_e4"),
  researchReportId: text("research_report_id").references(() => researchReports.id),
});

/** IMMUTABLE. A weekly look at an open thesis. */
export const thesisReviews = sqliteTable("thesis_reviews", {
  id: text("id").primaryKey(), // tr_<round>_<thesis>
  thesisId: text("thesis_id").notNull().references(() => theses.id),
  roundId: text("round_id").notNull().references(() => decisionRounds.id),
  status: text("status", { enum: ["intact", "weakened", "broken", "closed"] }).notNull(),
  note: text("note").notNull(),
});

/**
 * Operational, mutable: where a round's AI stage has got to. Batches take
 * minutes to hours, so the stage is resumable.
 */
// One row per round and AI config (D17): an experiment may run several AI configs side by side.
export const aiRoundState = sqliteTable(
  "ai_round_state",
  {
    roundId: text("round_id").notNull().references(() => decisionRounds.id),
    aiConfigId: text("ai_config_id").notNull(),
    status: text("status", { enum: ["research_pending", "decision_pending", "done", "skipped", "failed"] }).notNull(),
    researchHandle: text("research_handle"),
    decisionHandle: text("decision_handle"),
    message: text("message"),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [primaryKey({ columns: [t.roundId, t.aiConfigId] })],
);

// ---------------------------------------------------------------- operations

export const jobRuns = sqliteTable("job_runs", {
  id: text("id").primaryKey(), // <job>:<as_of or run key>
  job: text("job").notNull(),
  status: text("status", { enum: ["running", "succeeded", "failed"] }).notNull(),
  attempts: integer("attempts").notNull().default(1),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
  summary: text("summary"),
  error: text("error"),
});

export const ingestionEvents = sqliteTable(
  "ingestion_events",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    dataset: text("dataset").notNull(),
    subject: text("subject"), // e.g. a security id
    startedAt: text("started_at").notNull(),
    rowsIn: integer("rows_in").notNull(),
    rowsRejected: integer("rows_rejected").notNull(),
    status: text("status", { enum: ["ok", "partial", "failed"] }).notNull(),
    message: text("message"),
  },
  (t) => [index("ingest_dataset").on(t.dataset, t.startedAt)],
);

export const systemEvents = sqliteTable("system_events", {
  id: text("id").primaryKey(),
  at: text("at").notNull().$defaultFn(now),
  level: text("level", { enum: ["info", "warn", "error"] }).notNull(),
  kind: text("kind").notNull(),
  message: text("message").notNull(),
  ref: text("ref"),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: text("updated_at").notNull().$defaultFn(now),
});
