# AlphaLab — Architecture record

Answers §30 of [SPEC.md](SPEC.md). Proposed on 2026-12-06 and **not yet
approved**: the open questions are in [DECISIONS.md](DECISIONS.md). When a
decision changes this document, update it and add a dated line to the change
log at the bottom.

Related: [SCHEMA.md](SCHEMA.md) (database), [BUFFETT_QUANT.md](BUFFETT_QUANT.md), [BUFFETT_AI.md](BUFFETT_AI.md)
(first strategy), [CHECKLIST.md](CHECKLIST.md) (build progress).

---

## 1. What the repo already gives us (§30.1–2)

| Need | Existing pattern to reuse | Where |
|---|---|---|
| Next.js + Turso app served under a lab path | RevisionLab: Next 15, Drizzle ORM, `@libsql/client`, `basePath` only on Vercel, own Vercel project, root `vercel.json` rewrite `"/revisionlab(.*)" → revisionlab-*.vercel.app` | `apps/revisionlab/next.config.ts`, root `vercel.json` |
| Private access | Passcode middleware with a hashed cookie, login page rewritten in place (no redirect off `lab.tomwm.co.uk`) | `apps/revisionlab/src/middleware.ts`, `src/lib/auth-token.ts` |
| Migrations | `drizzle-kit` targeting Turso when `TURSO_DATABASE_URL` is set, local SQLite file otherwise | `apps/revisionlab/drizzle.config.ts` |
| AI provider wrapper | `src/lib/ai/provider.ts` (Anthropic) | RevisionLab |
| Kept out of the root npm workspace | `!apps/revisionlab` etc. in root `package.json` | root |

AlphaLab copies this shape: **`apps/alphalab`**, outside the npm workspace, its
own Vercel project, rewrite `"/alphalab(.*)" → alphalab-*.vercel.app/alphalab$1`.
Nothing else in the repo changes, so no other app is affected.

**The repo is public.** Everything committed is world-readable, including
strategy configs and GitHub Actions logs. Keys live only in Vercel and GitHub
secrets. See D2 in DECISIONS.md about where the worker runs.

## 2. Components

```
                 ┌──────────────────────── GitHub Actions (scheduled) ───────────────────────┐
                 │                                                                            │
 Yahoo chart ─▶ src/ingest (TypeScript, thin: fetch → validate → write raw rows)               │
 SEC EDGAR ───▶ src/ingest                                                                       │
 BoE SONIA ───▶ src/ingest                                                                       │
                 │            ▼                                                                │
                 │   engine (TypeScript, the only decision logic)                              │
                 │     metrics → valuations → screens → quant recommendations                  │
                 │     AI arm (provider-agnostic, Zod-validated) → validator → orders           │
                 │     execution engine → ledger → snapshots → evaluations                     │
                 └───────────────┬────────────────────────────────────────────────────────────┘
                                 ▼
                        Turso (libSQL)  ◀── read mostly ── Next.js app on Vercel (/alphalab)
                                                            UI, reports, settings, pause switch
```

* **`src/ingest/` (TypeScript).** Fetches, checks and writes raw facts with
  provenance. It makes no decisions. Prices come from the Yahoo chart
  endpoint that yfinance itself wraps, called directly, so the worker needs
  no Python (decided while building Phase 1; same source, same caveats).
* **`src/engine/` (TypeScript).** Every calculation and decision: metrics,
  valuation, screening, portfolio construction, the AI arm's prompting and
  validation, execution, accounting and evaluation. One implementation, imported
  both by the job runner (`tsx`) and by the Next.js UI, so the market explorer
  shows exactly the numbers the strategies used.
* **Job runner.** `npm run job <name>` inside GitHub Actions. Each job is
  idempotent (keyed by `job_name + as_of`), records a `job_runs` row, and can
  be re-run safely after a failure.
* **Next.js app.** Mostly read-only. The only writes are settings, the global
  pause switch, saved screens and approvals of strategy variants. It never
  places orders; orders are created only by jobs.

Vercel's function time limits never matter because no heavy work runs there.

## 3. Data providers (§30.3)

Checked 2026-12-06. Prices change; confirm on the provider's own page before
paying.

| Provider | What it would give us | Point-in-time? | Cost | Licence / reliability | Verdict |
|---|---|---|---|---|---|
| **SEC EDGAR** (XBRL `companyfacts`, filing index) | 10+ years of US annual and quarterly fundamentals, each fact with its **filing date** and accession number; 10-K/10-Q/8-K documents | **Yes** (the `filed` date) | Free | Public data, official API. Fair-access rule: ≤10 requests/s with a User-Agent naming a contact | **Use for US fundamentals and filings.** |
| **yfinance** (Yahoo chart endpoint, called directly) | Daily OHLCV, dividends, splits, FX, sector, market cap; UK and EU tickers | Prices yes. Fundamentals **no** (no publication dates, only ~4 annual periods) | Free | Unofficial scraper of Yahoo; Yahoo's terms allow personal use only; breaks and rate-limits from time to time | **Use for prices, dividends, splits and FX only**, behind the provider interface, with freshness and sanity checks. |
| **Bank of England database** | SONIA daily rate (series `IUDSOIA`) | Yes | Free | Official | **Use for cash and the cash benchmark.** |
| **EODHD** | Global EOD prices, fundamentals (US from 1985, non-US from 2000), dividends, splits; LSE and EU exchanges | Partial (filing dates for some markets) | Fundamentals feed ~$60/mo; All-in-one ~$100/mo; free sandbox excludes fundamentals | Licensed commercial data | **Best paid option for adding UK/EU** (D1). |
| **Financial Modeling Prep** | Fundamentals and prices; UK and Canada only from the Premium tier | Partial | Free 250 calls/day (US); Premium ~$69/mo (~$49/mo yearly) | Licensed | Viable alternative to EODHD; no advantage for us. |
| **Alpha Vantage** | Prices, some fundamentals | No | Free tier 25 requests/day | Licensed | Too limited for ~600 securities. Not used. |
| **Twelve Data** | Prices, FX, some fundamentals | No | Free 800 requests/day | Licensed | Possible **backup price source** for cross-checks. |
| filings.xbrl.org (ESEF) | UK/EU annual reports in iXBRL with filing dates | Yes, annual only | Free | Public filings | A free UK/EU route later, but IFRS tagging varies a lot by company; real parsing work. Parked. |

**What this means:** free data supports a properly point-in-time experiment
only for **US companies** (S&P 500 + Nasdaq 100, about 520 unique after
de-duplication). UK and European fundamentals need either a paid feed or must
be labelled "not point-in-time". Historical index membership is not free
anywhere; the live experiment does not need it (the universe is fixed when the
experiment starts), but backtests will carry survivorship bias. See D1.

## 4. Infrastructure beyond Vercel and Turso (§30.4)

| Need | Proposal | Notes |
|---|---|---|
| Scheduled jobs | GitHub Actions cron (Node 22) | Recommended: a small private repo holding only the schedules, each job checking out this repo's `main` (D2, open). That avoids GitHub's 60-day switch-off of schedules in public repos, keeps logs private and keeps heartbeat commits off `main`. Cron start times can drift by minutes and occasionally skip a run, so every job catches up on missed `as_of` dates. |
| Backups | Nightly job dumps Turso to a compressed SQL file stored as a GitHub Actions artifact (90-day retention) plus a monthly copy kept longer | Turso's own point-in-time restore on the free plan is short. |
| AI providers | Anthropic API first; OpenAI behind the same interface; Ollama only via a local worker the Mac pulls jobs for (Phase 5+, optional) | Keys in GitHub and Vercel secrets only. |
| Notifications | Phase 4: weekly and monthly reports inside the app. Email later (Resend free tier) if wanted | |
| Secrets | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `APP_PASSCODE`, `EDGAR_USER_AGENT`, later `EODHD_API_KEY`, `OPENAI_API_KEY` | |

## 5. Matched-pair experimental architecture (§30.7)

### 5.1 The decision round

Everything that two arms must share hangs off one immutable **decision round**:

1. **Freeze the snapshot.** At the round's `as_of` time (Friday 22:30 UTC
   for the weekly round, after the US close), the engine builds a
   `market_snapshot`: for every security in the universe version, the latest
   price, FX rate and every fundamental fact with `filed_at ≤ as_of`. The
   snapshot has a content hash. Both arms (and the shadow books) read only from
   this snapshot.
2. **Score once.** The quant engine scores and ranks the universe for the
   strategy version. The ranked shortlist is portfolio-independent, so it is
   identical for every arm of the philosophy by construction.
3. **Recommend per book.** Trade recommendations depend on holdings, and after
   the first week the quant and AI portfolios hold different things. So the
   engine produces two recommendation sets from the same ranking:
   * `quant_rec[Q]`: what the rules say for the Quant portfolio's own holdings
     (this is executed as-is);
   * `quant_rec[A]`: what the rules would do **if they managed the AI
     portfolio's current holdings**. This is the baseline the AI accepts,
     modifies or rejects, and it is what makes a "deviation" well-defined
     every week rather than only in week one.
4. **AI decides.** The AI arm receives the snapshot extract, strategy config,
   shortlist, `quant_rec[A]`, its own holdings, cash, open theses and past
   decisions. It returns a Zod-validated decision document.
5. **Validate deterministically.** The constraint validator (shared by all
   arms) trims or rejects anything that breaks a limit and records why.
   Invalid AI output, after one structured retry, means the AI arm *holds*
   this round and the round is flagged; it never silently falls back to the
   quant decision.
6. **Classify deviations.** Each difference between the AI's validated orders
   and `quant_rec[A]` becomes an `ai_intervention` row (selection, rejection,
   allocation, timing, retention, exit; valuation and risk come from the AI's
   stated reasons).
7. **Shadow book.** For each intervention, a `counterfactual` records the
   quant alternative at the **same execution fill** the real order got (or
   would have got), same costs, same starting position, and is marked to
   market at +30/+90/+180 days. These are decision-level estimates and are
   never summed into portfolio returns.
8. **Execute together.** All orders from the round go to the shared execution
   engine and fill at the next eligible open.

### 5.2 Two information modes as a triad, not two pairs

Running "structured" and "full-information" as separate pairs would need a
second Quant portfolio identical to the first. Instead each philosophy runs as
a **triad**:

| Portfolio | Sees | Compared with |
|---|---|---|
| Buffett Quant | snapshot | passive benchmarks |
| Buffett AI (structured) | snapshot + shortlist | Buffett Quant → measures reasoning |
| Buffett AI (full information) | the above + filings and announcements | Buffett Quant → measures reasoning + reading; Buffett AI (structured) → measures the value of reading alone (H8) |

Results stay separate by `experiment_condition`. Decided 2026-12-06 (D3).

### 5.3 Execution engine (shared, deterministic)

* **Timing.** Decision at `as_of` → fill at the **next session's open** on the
  security's exchange (exchange calendars for NYSE/Nasdaq, LSE and the main EU
  venues; holidays respected). Never at the close that informed the decision.
* **Price.** Daily data only, so: fill = open × (1 ± (half-spread + slippage)).
  Half-spread by liquidity bucket of 20-day average traded value
  (5 / 10 / 25 bp); slippage 5 bp. Configurable, identical for all arms.
* **Fees.** Commission per trade (default £0, configurable); **UK stamp
  duty 0.5% on purchases of UK shares** (not on sales, not AIM); FX
  conversion fee 0.15% on every non-GBP trade (configurable).
* **Liquidity.** An order may not exceed 1% of 20-day average traded value;
  larger orders are cut down and the cut is logged.
* **Invalid prices.** No fill if the open is missing, stale (>1 trading day
  old), zero, or moves >40% from the prior close without a matching
  corporate action. The order waits one session, then is cancelled with a
  reason.
* **Idempotency.** Each order has a deterministic id
  (`round_id + portfolio_id + security_id + side`); a unique index makes a
  second fill impossible.
* **Corporate actions.** Splits adjust quantity, never cash. Dividends credit
  cash on the pay date (ex-date entitlement), less withholding tax (US 15%
  assuming a W-8BEN, configurable). Delistings: cash out at the last traded
  price, flagged for review.
* **Cash** earns SONIA daily, the same as the cash benchmark, so holding cash
  is not artificially punished.
* **Limit drift.** Passive price moves may take a position above 10% or a
  sector above 30%. Nothing is sold on the day; at the next weekly round any
  position above **12%** is trimmed back to 10% and any sector above **35%**
  is trimmed back to 30%, for every arm alike. Below those bands, drift is
  left alone.

### 5.4 Constraint validator

Pure function `validate(portfolioState, proposedOrders, constraints) →
{accepted, adjusted, rejected[]}`. Enforces: no shorting, no leverage, cash
never negative after costs, max 10% a company and 30% a sector at the
estimated fill, max 25 holdings, universe membership, minimum trade £1,000,
the pause switch. The AI arm cannot reach the database or the execution
engine except through this function.

### 5.5 AI arm

* Provider-agnostic interface `decide(request) → DecisionDoc`; adapters for
  Anthropic first, then OpenAI; model id and version pinned per strategy
  version and recorded on every call.
* Company research is **shared and cached** per `(security, snapshot,
  research_model, info_mode)`, so two portfolios reviewing the same company
  in the same week pay once, and its cost is split between them in the cost
  ledger (allocation rule: equal shares among the portfolios that read it).
* Weekly work runs through the provider's **batch API** (about half price,
  results within 24 h, well inside the gap between Friday's round and
  Monday's open).
* Documents and news are wrapped as quoted, untrusted data with an explicit
  instruction not to follow anything inside them. The model has no tools
  that act; it only returns JSON.
* Budget: a hard monthly cap. When a round would breach it, **the whole round
  for that philosophy's AI arms is skipped** and recorded as a missed
  opportunity (the quant arm still trades), so comparisons are flagged rather
  than quietly biased.

### 5.6 Schedule (MVP)

| When (UTC) | Job |
|---|---|
| Daily 23:00 Mon–Fri | Ingest prices, FX, dividends, splits; process fills for the day; post dividends and SONIA; value portfolios; freshness checks |
| Daily 06:00 | Ingest EDGAR filings index (new 10-K/10-Q/8-K) → update facts |
| Fri 22:30 | Weekly round: snapshot → score → recommend → AI batch submitted |
| Sat/Sun | Collect AI batch → validate → classify deviations → queue orders for Monday |
| 1st of month | Monthly evaluation and report |
| Nightly | Backup |

Event-driven reviews (earnings, profit warnings) are **deferred** (see §8).

## 6. Implementation plan (§30.5)

Follows SPEC §28, re-cut so each phase ends in something that runs. Detailed
ticks are in CHECKLIST.md.

| Phase | Delivers | Exit test |
|---|---|---|
| **1. Foundation** | App shell at `/alphalab`, passcode, schema + migrations with immutability triggers, provider interface, US universe v1, EDGAR facts + yfinance prices/dividends/splits/FX + SONIA ingestion with provenance and quality flags, metric library, market explorer (read-only), data-health page | Universe of ~520 US securities loaded with 10 years of facts and prices; metrics reproducible from the database |
| **2. Buffett Quant** | Valuation models (DCF, owner earnings, reverse DCF, historical multiples), strategy config format, screen/score/rank, portfolio construction, recommendations; **config sent to Tom for approval and frozen** | Same snapshot + config → byte-identical recommendations (hash test) |
| **3. Execution & benchmarks** | Exchange calendars, execution engine, ledgers, valuation snapshots, accumulating-ETF benchmarks and SONIA cash, performance and risk metrics, portfolio page and charts | Ledger replay reproduces every snapshot; dividends and FX reconcile |
| **4. Buffett triad (MVP)** | Shared research cache, AI decision step, validator, interventions, shadow book, journal, matched-pair page, scheduled weekly round, budget cap, pause switch, weekly report | All SPEC §29 validation tests pass; runs two consecutive weeks unattended |
| **5. Other philosophies** | Graham, Growth, Contrarian, Momentum triads; leaderboard; attribution page | |
| **6. Adaptive** | Evaluator, versioned variants, branching, strategy lab, monthly report | |
| **7. Backtests** | Quant-only US backtests, walk-forward, labelled exploratory | |
| **8. Experiment start** | Freeze, record hypotheses, go live | |

The live experiment can start after Phase 4 with only the Buffett triad
(the MVP the spec asks for), while Phases 5–7 are built. Adding philosophies
later means they start later; their own pairs stay matched, but they are not
compared with Buffett as if they began at the same time.

## 7. Operating costs (§30.10)

**Infrastructure: £0 a month expected.** Vercel Hobby, Turso free tier and
GitHub Actions on a public repo. Storage estimate: ~520 securities × ~2,600
trading days of prices ≈ 1.4 M rows plus ~3 M facts, comfortably under a
few hundred MB. Row reads are the thing to watch: the explorer must read
precomputed per-snapshot scores, not recompute from facts on each page load.

**Data: £0** for the US-only MVP; **~£48–80 a month** if UK/EU is added via
EODHD or FMP (D1).

**AI (weekly, structured + full-information Buffett AI arms):** working
estimates, to be replaced by measured costs after the first two rounds:

| Item | Volume per week | Tokens |
|---|---|---|
| Company research (shortlist ~25 + holdings ~20, shared, ~70% reused week to week, so ~15 fresh) | 15 calls × 2 modes | ~12k in / 2k out each |
| Portfolio decision | 2 calls | ~40k in / 5k out each |
| Monthly evaluation | 1 call a month | ~60k in / 6k out |

Roughly 0.5 M input and 0.07 M output tokens a week. On a mid-tier model
that is **a few pounds a month for the Buffett triad**; on a frontier model,
somewhat more, still within £20–£50. All five philosophies plus adaptive
(about 12 AI arms) on a mid-tier model with batch and caching should land
around **£20–£40 a month**; on a frontier model for everything, it would
likely exceed £50. Exact per-token prices to be checked against the
provider's current price list when D4 is decided.

## 8. Recommended simplifications that keep the experiment honest (§30.12)

1. **US-only universe for the first live experiment** (decided, D1). Free,
   official, point-in-time fundamentals beat a wider universe with
   look-ahead risk. Benchmarks are US-focused too (D8): S&P 500 primary,
   global secondary, SONIA cash; no UK benchmark for now.
2. **Weekly decisions only; no event-driven trading in the MVP.** Events
   are logged and shown to the AI at the next weekly round. This keeps
   decision opportunities identical by construction. Event-driven rounds can
   be added later as extra shared rounds.
3. **One AI model for the MVP**, pinned. Model comparison (H7) is a later
   arm on the same quant control.
4. **Exclude financials and real estate from Buffett Quant v1** (both arms),
   because FCF, ROIC and EV-based ratios don't describe banks, insurers or
   REITs. A proper financials module is a later version. See BUFFETT_QUANT.md.
5. **Valuation models in order of need:** FCF DCF, owner-earnings DCF and
   reverse DCF first (Buffett); historical multiples next (Graham,
   Contrarian); comparables and dividend discount in Phase 5.
6. **Reports in the app before notifications.**
7. **Backtests quant-only** and labelled exploratory (survivorship bias,
   no index history).
8. **Defer custom saved screens** in the explorer until Phase 5.

## 9. Major risks (§30.11)

**Technical**

| Risk | Mitigation |
|---|---|
| yfinance breaks or gets rate-limited mid-experiment | Provider interface; Twelve Data free tier as backup price source; freshness alarm; execution refuses stale prices, so a data outage delays trades for all arms equally instead of corrupting them |
| GitHub disables cron after 60 days without repo activity | Heartbeat commit or private worker repo (D2); data-freshness alarm on the overview page |
| Public Actions logs | Jobs log counts and ids, never prompts, rationales or keys |
| EDGAR tagging quirks (custom tags, restatements, fiscal-year shifts) | Concept fallback lists per metric; first-filed value used for point-in-time, restatements stored as later versions; per-company quality flags; manual spot-check of 20 companies against filings |
| Turso free-tier read limits | Precomputed scores per snapshot; indexed queries; explorer paginates |
| Provider changes a model behind a pinned id | Record the returned model id and system fingerprint where available; flag changes |

**Experimental**

| Risk | Mitigation |
|---|---|
| Six months, ~20 holdings, weekly rounds: little statistical power | Paired comparisons on weekly return differences with block bootstrap intervals; report sample sizes; language in reports limited to "evidence so far" |
| Quant and AI books overlap heavily, so differences are small | That is the point of a paired design: it *raises* power for the difference. Report overlap alongside |
| Look-ahead via the model's training data | Live forward testing is primary; historical AI runs labelled exploratory |
| Look-ahead via data (restated figures, current sector labels) | `filed_at` gating; sector from EDGAR SIC as filed |
| Budget exhaustion biasing pairs | Whole-round skip, flagged (5.5) |
| Many comparisons (5 philosophies × modes × models) | Pre-register H1–H8 and the primary metric before start; adjust for multiple comparisons |
| Higher risk mistaken for skill | Risk-adjusted primary metric; report beta and factor tilts |

---

## Change log

- 2026-12-06: first draft (Claude), awaiting Tom's decisions D1–D8.
- 2026-12-06: D1 (US only), D3 (triad), D4, D7 and D8 (US benchmarks, UK
  dropped) decided. D2 recommendation changed to a private worker repo.
  D2 and D6 still open. D5 decided (contact kept out of the repo).
- 2026-12-06: all decisions made (D2 private worker repo, D6 Buffett Quant
  approved). Phase 1 build choices: no Python (Yahoo chart endpoint called
  from TypeScript); universe membership from Wikipedia (S&P 500 and
  Nasdaq-100 lists) with CIKs from the SEC; sectors are GICS from the S&P 500
  list (ICB mapped to GICS for the ~15 Nasdaq-only names); reported facts
  stored as REAL (see SCHEMA.md); facts become visible the day *after* their
  filing date; snapshots are built weekly, not daily, to keep Turso usage low.
* 2026-12-06 — Phase 2 built (not yet frozen). Valuation metrics join the
  snapshot (engine v3). Strategies are JSON configs validated by Zod and
  hashed as canonical JSON; the ranking engine and the recommendation engine
  are pure functions. New immutable tables: strategy_versions, ranking_runs,
  quant_rankings. Jobs: `preview` (prints, saves nothing), `freeze`, `rank`.
  The web pages compute rankings live from the snapshot; stored rankings
  must reproduce the same hash. Trial run and the open E5 question: see
  BUFFETT_QUANT.md §9 and D10.
* 2026-12-07 — Phase 3 built: US/UK exchange calendars computed from the
  holiday rules (they match every price bar on record), the shared
  execution engine, append-only ledgers with deterministic ids, daily
  processing (interest, splits, fills at the next open, dividends,
  delistings, valuation), weekly rounds, VUAG/VWRP/cash benchmarks,
  performance and risk measures, and the portfolio pages. `npm run job --
  daily` now also advances every live experiment. The first dry run found
  share-count bugs (D11): engine v6, `buffett-quant@2`.
* 2026-12-07 — Phase 4 built (not yet run against the real model): AI
  configs in `src/strategies/ai` (buffett-ai@1, claude-sonnet-5-5 pinned,
  £30/month cap), provider interface with an Anthropic adapter (batch and
  sync, structured JSON outputs, no server-side model fallback: a refusal is
  an invalid answer and the arm holds) and a mock for tests; filing text from
  EDGAR for the full-information arm; the pure constraint validator
  (`engine/constraints.ts`) and intervention classifier
  (`engine/interventions.ts`); quant_rec[A] for AI books; a resumable AI
  stage per round (`jobs/ai.ts`); journal, interventions, theses and the
  shadow book (marked at +30/90/180 days, trading costs excluded); pages
  `/ai` and `/journal/[id]`. Migrations 0006–0007. Details: BUFFETT_AI.md.
* 2026-12-07 — Buffett AI v2 (D12) after an outside review of the first
  dry run: versioned prompt sets (`src/ai/prompt-sets.ts`), a 10% hurdle and
  a 25% cash cap enforced by rule, research memory, cost basis in the
  decision input, checked reversals, deferrals and thesis conditions,
  corrected metric definitions, and a cash-effect measure. Experiments now
  name their AI config (`--ai=buffett-ai@2`). See BUFFETT_AI.md §8.
* 2026-12-07 — Buffett AI v3 (D13) after the review of the v2 dry run:
  expected returns computed by code from model-supplied inputs
  (`engine/returns.ts`), position size capped by downside to a bear value,
  per-name arithmetic and cost-aware switch candidates in the decision
  input, and early warnings on theses. The review pack gained exact
  research per arm and a quant-adjusted cash gap. See BUFFETT_AI.md §9.
* 2026-12-07 — Buffett AI v4 (D14): the v3 dry run failed every decision
  because the hurdle, sizing and 25% cap couldn't all be met. In v4 the cap
  wins: below-hurdle buys fill what the cap needs, the top-up reaches past
  unrejected names to avoided ones if it must, and only the form of an
  answer can fail it. Research is keyed on what research depends on and
  can be copied between configs (`copy-research`). See BUFFETT_AI.md §10.
* 2026-12-07 — Buffett AI v5 (D15): switch candidates at any return over
  the holding's horizon, more code-computed arithmetic per name, and trade
  origins and original requests recorded; the review pack shows every
  alternative's arithmetic and reused research cost. See BUFFETT_AI.md §11.
* 2026-12-07 — Buffett AI v6 (D16): a fully invested arm with no return
  hurdle (cash at most 2%), to run beside v5's ~25% "dry powder". See
  BUFFETT_AI.md §12.
* 2026-12-08 — Several AI configs per experiment (D17): AI round state is
  per round and config (migration 0008), configs sharing research take
  turns and share its cost, arms have plain names, and dry runs are listed
  under "Archive".
