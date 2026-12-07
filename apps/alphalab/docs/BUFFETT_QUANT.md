# Buffett Quant v1 — proposed methodology

**Status: frozen.** Approved by Tom (D6, D9 for rule E4, D10 keeping E5
after the trial run). First frozen 2026-12-06 as `buffett-quant@1` on engine
v3; the same rules were re-frozen 2026-12-07 as **`buffett-quant@2` on
engine v6** after the Phase 3 dry run found share-count bugs in the engine
(D11). Configs live in `src/strategies/` and as `strategy_versions` rows with
content hashes; they can never be edited, and any change is a new version.

SPEC §9.1 weights are kept unchanged. Changes from the brief are marked
**[change]** with the reason.

## 1. Universe and timing

* Universe: the experiment's universe version (US-only S&P 500 ∪ Nasdaq 100
  under D1's recommended option).
* **[change] Excluded sectors: Financials and Real Estate.** FCF, ROIC,
  EV/EBIT and net debt don't mean the same thing for banks, insurers and
  REITs, and a quality screen built on them would score them randomly. The
  brief says to account for sector differences; v1 does that by leaving them
  out rather than scoring them badly. Cost: real Buffett portfolios hold a lot
  of financials. A financials module (ROE, P/B, combined ratio) is a
  candidate for `@2`. The AI arm has the same exclusion, so the pair stays
  matched.
* Liquidity: 20-day average traded value ≥ $20 m.
* Data: everything is read from the round's `market_snapshot`, so only facts
  with `filed_at ≤ as_of` exist. "Last 5 fiscal years" means the five most
  recent fiscal years whose 10-K was filed before `as_of`. TTM figures use
  the four most recent filed quarters.
* Sector: GICS sector from the S&P 500 constituents list (current, not
  point-in-time); ICB industry mapped to GICS for the few Nasdaq-100-only
  names. Changed from SIC during Phase 1: GICS is what the brief's sector
  limits mean, and it maps cleanly to the Financials / Real Estate exclusion.

## 2. Metric definitions

All computed by the shared engine; null when an input is missing.

| Metric | Definition |
|---|---|
| FCF | Operating cash flow − capital expenditure |
| FCF margin | FCF ÷ revenue |
| Gross margin / operating margin | Gross profit ÷ revenue; operating income ÷ revenue |
| ROIC | NOPAT ÷ average invested capital. NOPAT = operating income × (1 − tax rate), tax rate = effective rate clipped to [10%, 30%], 21% if not computable. Invested capital = total debt + total equity − cash and short-term investments, averaged over start and end of year |
| ROE | Net income ÷ average equity (null if equity ≤ 0) |
| Cash conversion | FCF ÷ net income, 5-year median |
| Margin stability | Standard deviation of operating margin over 5 years (lower is better) |
| Profit years | Count of the last 5 years with net income > 0 |
| FCF years | Count of the last 5 years with FCF > 0 |
| Net debt / EBITDA | (Total debt − cash) ÷ EBITDA (negative = net cash) |
| Interest coverage | Operating income ÷ interest expense (∞ when interest is 0 and debt is 0; null when unreported) |
| Current ratio | Current assets ÷ current liabilities |
| Share-count change | 5-year CAGR of diluted shares (negative = buybacks) |
| Reinvestment return | Δ operating income over 5 years ÷ cumulative net investment (capex − depreciation + Δ working capital); capped at ±100% |
| FCF yield | TTM FCF ÷ enterprise value |
| Earnings yield | TTM operating income ÷ enterprise value |
| EV | Market cap (snapshot price × latest diluted shares) + total debt − cash |
| Margin of safety | (Base-case intrinsic value − price) ÷ base-case intrinsic value |

## 3. Intrinsic value (FCF DCF)

Three scenarios, all assumptions stored with each estimate.

| Assumption | Pessimistic | Base | Optimistic |
|---|---|---|---|
| Starting FCF | min(TTM, 3-yr average) | 3-yr average FCF | TTM FCF |
| Growth, years 1–5 | ½ × base | min(5-yr revenue CAGR, 10%), floored at 0% | base + 3 pp, max 15% |
| Growth, years 6–10 | Fades linearly to terminal | same | same |
| Terminal growth | 2.0% | 2.5% | 3.0% |
| Discount rate | 10% | 9% | 8% |

Equity value = PV of FCF − net debt; per share ÷ diluted shares. The single
discount rate for all companies is deliberate: no beta estimates, fewer free
parameters. A reverse DCF (the growth rate the current price implies at 9%)
is stored for the AI arm and the explorer, but is not scored in v1.

The UI always shows the three values as a range, never a single "fair
value".

## 4. Eligibility gates (all must pass to be bought)

| Rule id | Rule |
|---|---|
| `E1_fcf` | FCF years ≥ 4 of 5 |
| `E2_profit` | Profit years ≥ 4 of 5, and the latest year > 0 |
| `E3_roic` | 5-year median ROIC ≥ 10% **and** ≥ the sector median |
| `E4_debt` | Net debt / EBITDA ≤ 3.0, and interest coverage ≥ 5 (or no debt). **If interest expense isn't reported:** net debt / EBITDA ≤ 1.5 alone, recorded as `E4_debt_no_interest` (D9) |
| `E5_mos` | Base-case margin of safety > 0 |
| `E6_data` | Five filed fiscal years available; no required input null |
| `E7_liquidity` | 20-day average traded value ≥ $20 m |

## 5. Scoring

1. **Normalise.** Each metric becomes a percentile (0–100) within its sector
   across the *whole* scored universe (not just eligible names), with the
   direction set so higher is always better. If a sector has fewer than 8
   companies with the metric, the universe-wide percentile is used instead.
   Values are winsorised at the 2nd and 98th percentiles first.
2. **Factors** = average of their metric percentiles.

| Factor (weight) | Metrics |
|---|---|
| Quality and capital efficiency (35%) | 5-yr median ROIC, 5-yr median ROE, gross margin, FCF margin |
| Valuation and margin of safety (30%) | Margin of safety, FCF yield, earnings yield |
| Consistency (15%) | Margin stability, cash conversion, FCF years |
| Resilience (15%) | Net debt / EBITDA, interest coverage, current ratio |
| Capital allocation (5%) | Share-count change, reinvestment return |

3. **Missing data.** A factor needs at least half of its metrics; otherwise
   the company gets no score and is not eligible (`E6_data`). Missing values
   are never treated as zero or as the median.
4. **Total score** = weighted sum, 0–100.
5. **Ranking** among eligible companies by total score. Ties broken by
   higher valuation factor, then larger market cap, then `security_id`
   ascending. Fully deterministic.

## 6. Portfolio rules

| Rule | Value |
|---|---|
| Target holdings | 20 |
| Weight | Equal, 5% each at purchase |
| **Buy** | Rank ≤ 20 **and** total score ≥ 60 **and** not already held **and** sector below its cap |
| **Hold zone** | Keep while rank ≤ 40 and gates `E1`–`E4` still pass |
| **Sell** (`S1`–`S4`) | S1: rank > 40 for two consecutive rounds. S2: fails `E1`–`E4` on a newly filed year. S3: price > 120% of base-case value (margin of safety < −20%). S4: leaves the universe or is delisted |
| Not a sell reason | Price falls on their own (the spec says so explicitly) |
| Sector cap | 30% (max 6 names per sector at 5%); when full, skip to the next-ranked name in another sector |
| Single-name cap / drift | 10% hard; trimmed to 10% only when drift exceeds 12% (shared rule) |
| Rebalancing | No re-weighting of winners back to 5% except the drift rule. Positions are only added or removed |
| Turnover limits | At most 4 buys and 4 sells per weekly round; minimum holding 4 weeks except for S2 and S4 |
| Minimum trade | £1,000 |
| Cash | Whatever is not invested stays in cash (earning SONIA) when fewer than 20 names qualify; no forced buying |
| Initial build | Week 1 buys up to 20 at once (the 4-buy limit starts from week 2), so both arms start fully invested at the same time |
| Frequency | Weekly round (Friday close → Monday open) |

## 7. What gets recorded for every decision

Rule ids that fired, every metric and factor score, the rank, the three
valuations with their assumptions, the sizing calculation (target value →
estimated shares at the snapshot price → filled shares), and the snapshot
id. Hold decisions are recorded too.

## 8. Feasibility notes

* Every input is available from EDGAR `companyfacts` for nearly all US
  filers. The awkward ones are interest expense (several competing tags) and
  capex (sometimes reported net of disposals); each canonical concept gets an
  ordered list of fallback tags and a quality flag when a fallback was used.
* Expected eligible count after gates: roughly 60–120 of the ~430 US
  non-financial names, enough for 20 holdings without the score floor
  binding often. To be confirmed on real data in Phase 2, **before**
  freezing, by running the screen on the current snapshot (not by tuning on
  past returns).
* Expected portfolio character: large-cap, high-margin, low-debt; likely
  tilted to technology, healthcare and consumer staples. The sector cap
  matters.

## 9. Trial run, 2026-12-04 snapshot (engine v3), before freezing

(Rerun on engine v6 for `@2`: 28 eligible, same funnel shape; E5 still
the binding gate. See D11.)

Config file `src/strategies/buffett-quant@1.json`, ranking hash `668442854cbb`.
Reproduce with `npm run job -- preview --as-of=2026-12-04`.

| Step (cumulative) | Companies left |
|---|---|
| Universe | 515 |
| Excluding Financials, Real Estate | 409 |
| E1 FCF positive 4 of 5 years | 309 |
| E2 profitable 4 of 5 years and latest | 281 |
| E3 ROIC ≥ 10% and ≥ sector median | 153 |
| E4 debt (21 pass on the D9 branch) | 132 |
| **E5 margin of safety > 0** | **29** |
| E6, E7, complete score | 29 |
| Buy band (rank ≤ 20, score ≥ 60) | 20 |

**Finding: E5 is far tighter than §8 expected (29 eligible, not 60–120).**
Only 70 of the 320 non-financials with a valuation trade below their
base-case DCF; the median company is priced 67% above it, and the median
price implies 14.5% a year of growth for five years against the base case's
10% cap and 9% discount rate. Quality names such as Apple, Microsoft,
Costco, Coca-Cola and Nvidia all fail E5 alone.

The rule still works as written (20 names fill the buy band), and the top 20
barely changes if E5 is loosened, because the valuation factor already
scores price. What E5 changes is the bench: with 29 eligible names, a
holding that is sold has few replacements, so the portfolio will often hold
cash. Counts with E5 changed (counts only, no returns looked at):

| E5 variant | Eligible | Top 20 overlap with as-written |
|---|---|---|
| As written: margin of safety > 0 | 29 | — |
| Margin of safety > −20% (the S3 sell line) | 38 | 18 of 20 |
| No E5 gate (valuation factor only) | 132 | 15 of 20 |

Top 20 as written: CF, EOG, ADBE, DECK, PAYX, AOS, LULU, SNA, ZTS, CPRT, FOX,
IT, INTU, MPC, RMD, TXT, REGN, ALGN, UNH, ACN. Sectors: Industrials 5,
Health Care 5, IT 4, Energy 2, Consumer Discretionary 2, Materials 1,
Communication Services 1; the 30% sector cap doesn't bind.

Decision D10 (2026-12-06): Tom kept E5 as written.

### Interpretations made while coding (no rule changed)

* **Two ranks.** `rank` orders companies passing every gate (the buy list).
  `hold_rank` orders every scored company passing the hold gates E1–E4, so
  a holding whose price rises above its base value (failing E5) keeps a rank
  for the hold-zone test. Otherwise S1 would sell it two weeks later and S3's
  120% line would never be reached.
* **S2** fires whenever a hold gate fails. E1–E4 read only filed figures
  (and sector medians of filed figures), so in practice they change only
  when a new filing arrives, which is what "on a newly filed year" means.
* **Sector cap when full** skips to the next name inside the buy band; it
  never reaches beyond rank 20.
* **Sells per round** are capped at 4, in the order S4, S2, S3, S1; extra
  sells wait for the next round.
* `E6_data` is checked as five filed fiscal years; a company whose factors
  lack data fails as `no_score`, which §5 already treats as ineligible.
