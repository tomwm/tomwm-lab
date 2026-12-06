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
