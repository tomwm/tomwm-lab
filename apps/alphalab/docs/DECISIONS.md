# AlphaLab — Decisions

Open decisions first. When Tom decides one, move it to "Decided" with the
date and the answer, and update ARCHITECTURE.md if it changes anything.

## Open

_None._

## Decided

### D17. One live experiment with both AI configs — 2026-12-08: decided by Tom
Tom wants the quant, v5 and v6 (each structured and full information) and
the benchmarks on one page. An experiment may now hold several AI configs
(`--ai=buffett-ai@5,buffett-ai@6`). The AI stage runs once per config, with
its state keyed by round and config (`ai_round_state`, migration 0008).
Configs that share research (the same research key) take turns: a later
one waits while an earlier one's research batch is out, then finds the
reports cached, so nothing is paid for twice. Research written in one
config's pass is charged in equal shares to every arm of either config in
that mode. Arms get plain names ("AI v5 · dry powder (full information)",
"AI v6 · fully invested (structured)"), and the experiment pickers list
live experiments first, with dry runs under "Archive". A free rehearsal on a
copy of the database (worst case and picker, three rounds, mock model) gave
24 of 24 valid decisions, v5 at about 24% cash and v6 at 0.5–2% (4–8% for a
round or two when the AI tried to sell everything and the per-round limits
slowed the top-up).
The live experiment, `live-v5-v6` ("Live: AI v5 and v6"), was created on
2026-12-08 with a first round on Friday 2026-12-11, a forward run from the
start. The weekly run (Saturday 09:00) advances it; the dry runs are off
the schedule.

### D16. A fully invested AI arm with no hurdle — 2026-12-07: decided by Tom
v5 sits at about 25% cash: few names clear the 10% hurdle on computed
returns, and below-hurdle buys are only allowed to fill what the cap needs.
Tom worried it could never beat a fully invested quant, and asked for one
more AI with no cash hurdle. Buffett AI v6 (`buffett-ai@6`, prompts
`buffett-ai-prompts@6`) is v5's machinery with the hurdle set to 0 and
cash at most 2% after its trades, the rest invested by rule (the AI's
names, then unrejected shortlist names, then avoided ones, by base-case
return within sizing). It tests stock selection alone against the fully
invested quant. v5 runs beside it as the "dry powder" arm: together they
show whether holding cash to deploy after falls pays. The dry runs ran
each as its own experiment; the live run holds both (D17), with the same
quant rules and the same research.

### D15. Buffett AI v5: switching at any return, more arithmetic, trade origins — 2026-12-07: agreed by Tom
The outside review of the v4 dry run found: holdings at 2.7% were kept
because switch candidates only considered names above the 10% hurdle;
narratives contradicted their own numbers (a dividend "exceeding" owner
earnings at 84% cover, "no rerating" on a forecast that needed 11× → 14×,
an exit multiple called "below" a lower current one); the AI's original
request was overwritten when the code cut it; and attribution mixed the
AI's cap-driven buys with its free choices. Buffett AI v5 (`buffett-ai@5`,
prompts `buffett-ai-prompts@5`), otherwise v4:

* **Switch candidates at any return:** each holding against the best
  feasible alternative (unheld shortlist name, or an add to another
  holding with room for a minimum trade), where the alternative's base case
  gives at least 3% more terminal wealth over the holding's horizon after a
  round trip's costs. One-off costs and annual gaps are compared over the
  same horizon.
* **More arithmetic per name:** today's multiple against the exit multiple
  and the return a year that change implies, the price that gives the
  hurdle, dividend per share and cover, and the £ loss in the bear case.
  The prompt says to use these instead of prose arithmetic, and to call the
  return a base case.
* **Records (v4 and v5):** each trade stores who chose it and why
  (`ai_choice`, `ai_cap_required`, `rule_top_up`, `rule_override_avoid`,
  `drift_trim`) and the AI's request before any cut. The review pack shows
  these, every alternative's arithmetic, and research reused from another
  run alongside new spend.

Stated plainly, the strategy is at least 75% invested, preferring base-case
returns of 10% or more. Smoother sizing, cash-policy replays, input stress
tests, condition IDs and repeated paired tests go to Phase 6.

### D14. Buffett AI v4: the cash cap wins over the hurdle — 2026-12-07: decided by Tom
The v3 dry run (`ai-trial-v3`) failed every decision. With returns computed
by code, the model's own inputs gave about 6% a year on average (v2's
stated returns averaged 9.4%, and every v2 buy sat at or above 10%), so
only 2–5 names a round cleared the 10% hurdle; sizing by downside capped
most at 5–7%. The model said it wanted 60–90% cash, v2's check rejected any
cash plan above the 25% cap, and a rejected decision holds, so both arms sat
in cash. The hurdle, the sizing and the cap could not all be met. Tom chose
that the cap wins. Buffett AI v4 (`buffett-ai@4`, prompts
`buffett-ai-prompts@4`), otherwise v3:

* A cash plan above the cap is recorded (`ai_cash_plan`), not rejected.
* Buys below the hurdle are allowed, but only to fill what the cap needs:
  everything kept or bought at or above the hurdle counts first, and
  below-hurdle buys share the rest, best computed return first; the excess
  is cut and noted (`ai_hurdle_cut`).
* Cash left above the cap is invested by rule, within sizing: the AI's
  buy/add/hold names by computed return, then unrejected shortlist names by
  computed return, then, only if still short, names it avoided or deferred
  (noted "overriding the AI's avoid"). Never a name it is selling.
* A buy or hold with no computable return ranks last instead of failing; a
  position on an unknown security is dropped and logged.
* Research is keyed on what research depends on, not the whole config, and
  v3's 150 reports were copied to v4 (`copy-research`), so the rerun paid
  for decisions only.

Before spending, the rules were rehearsed free on a copy of the database
with a mock model that wanted 95% cash and avoided everything: all
decisions valid, cash 24–25% after every round. v3 stays frozen as the
record of the failed run.

### D13. Buffett AI v3: computed returns and risk-based sizing — 2026-12-07: agreed by Tom
The outside review of the v2 dry run found the arms' stated expected
returns were not reproducible from their own fair values, positions were
sized without reference to downside, and holdings below the hurdle were
kept without being compared with better names. Tom agreed a v3 as the last
version before the live experiment; later changes go to Phase 6.
Buffett AI v3 (`buffett-ai@3`, prompts `buffett-ai-prompts@3`):

* **Computed returns:** the model supplies inputs (normalised owner
  earnings per share, per-share growth, dividend payout, exit multiple,
  horizon 3–10 years); the code computes
  ER = ((exit × E_h + Σ payout × E_t) ÷ price)^(1/h) − 1 and tests the 10%
  hurdle on it. A decision may use its own inputs, but if they move the
  return more than 2 points from research's it must say why.
* **Sizing by downside:** the bear-case value per share gives the loss
  from today's price, which caps the weight at purchase: down ≤25% → 10%,
  ≤40% → 7%, ≤60% → 5%, worse or no bear value → 3%; confidence below 0.5
  → at most 5%. Larger targets are cut and noted; the cash-cap top-up
  respects the same caps.
* **Arithmetic supplied:** each name's price against the fair value range,
  computed return and downside, sizing cap, current weight and £ room.
* **Switching:** the code pairs holdings below the hurdle with the best
  unheld name that clears it by more than a round trip's costs; each pair
  must be answered (switch, or keep with a reason).
* **Early warnings** from research join each thesis's conditions, and the
  prompts say evidence must measure the same thing over the same period.

The 25% cash cap (D12) is unchanged. v1 and v2 stay frozen.

### D12. Buffett AI v2: hurdle and a 25% cash cap — 2026-12-07: decided by Tom
After an outside review (ChatGPT) of the first dry run, v1's AI arms held
36–49% cash with no stated policy, so their results mixed stock picking
with sitting out the market. Tom chose option C of three (A: hurdle, any
cash; B: fully invested; C: hurdle plus a cash ceiling). Buffett AI v2
(`buffett-ai@2`, prompts `buffett-ai-prompts@2`):

* **Hurdle:** buys and adds must expect at least 10% a year total return.
* **Cash cap:** at most 25% cash after the AI's trades. Excess is invested
  by rule: the AI's own buy/add/hold names by expected return, then
  shortlist names it didn't reject, in rank order, within the 10% / 30%
  caps. It never buys a name the AI rejected. Rule top-ups are marked and
  not counted as AI deviations. If the caps leave nowhere to invest, the
  excess stays and is logged.
* A **cash effect** measure (actual value minus the same book fully
  invested pro rata) separates cash from selection.

Also in v2, from the same review: research sees its previous report and
must explain material changes; decisions see cost basis and gains; every
reversal names what changed; deferrals name a missing fact and review
date; each thesis condition is checked with its latest observation; and
the metric definitions match the code (v1 told the model margin of safety
was upside). v1 and its prompts stay unchanged for experiments that pinned it.

### D11. Buffett Quant re-frozen as `@2` on engine v6 — 2026-12-07: confirmed by Tom
The Phase 3 dry run found share-count bugs in the metrics engine: a cover-
page share count filed before a stock split wasn't restated (Monster,
Carvana, SanDisk), price series for volatility and moving averages were
multiplied rather than divided by later splits, and 15 multi-class
companies (Mastercard, Accenture, Nike, UPS, Regeneron, A. O. Smith and
others) were using cover counts from 2010–2019. Engine v6 fixes all three
(v4 and v5 were superseded on the same day without being used).
`buffett-quant@1` is pinned to engine v3, and frozen versions never change,
so the **identical rules** are frozen as `buffett-quant@2` on engine v6.
No rule or parameter changed; nothing live ever ran on `@1`. On the
2026-12-04 snapshot: 28 eligible (was 29), top-20 differences REGN out,
AOS and CTSH in, ranks shuffled slightly.

### D10. Buffett Quant E5 — 2026-12-06: keep as written
The trial run (BUFFETT_QUANT.md §9) showed margin of safety > 0 leaves 29
eligible companies, not the 60–120 expected. Tom kept the rule unchanged:
it is the margin-of-safety idea itself, and freezing it untouched keeps the
"never tuned" promise. Accepted cost: a thin bench, so the portfolio may
hold cash when names are sold. `buffett-quant@1` frozen the same day.

### D9. Buffett Quant E4 without reported interest — 2026-12-06: net debt / EBITDA ≤ 1.5
Found on real data: 27 of 409 non-financial companies (Apple, Texas
Instruments, Exxon, Boeing, Disney, General Dynamics among them) don't report
interest expense as its own line. For them, E4 is judged on net debt / EBITDA
≤ 1.5 alone (half the normal 3.0 ceiling), and the decision record notes that
the interest test couldn't be applied. Companies that do report interest keep
the original test.

### D2. Worker location — 2026-12-06: private repo
A small private GitHub repo holds only the scheduled workflows; each job
checks out this repo's `main` and runs the AlphaLab job. No 60-day
schedule switch-off, private logs and secrets, no heartbeat commits on the
public repo. Created when the first scheduled job is ready.

### D6. Buffett Quant v1 — 2026-12-06: methodology approved
Tom approved [BUFFETT_QUANT.md](BUFFETT_QUANT.md) as written, including
excluding financials and real estate. It is frozen as `buffett-quant@1` in
Phase 2 after one run on a current snapshot to check eligible counts; if
that run shows a rule can't work as written, the change goes back to Tom
before freezing. Parameters are never tuned on returns.

### D1. Universe — 2026-12-06: US only
S&P 500 ∪ Nasdaq 100 (~520 securities), fundamentals from SEC EDGAR
(point-in-time, free); prices, dividends, splits and FX from yfinance. UK and
Europe later as a new universe version, probably via a paid feed.

### D5. SEC EDGAR contact — 2026-12-06: Tom's email alias
The SEC requires a contact in the User-Agent of every automated request.
Tom chose an email alias. **The address is deliberately not written in this
public repo**: it lives in `apps/alphalab/.env.local` (gitignored) and will
go into the worker repo's `EDGAR_USER_AGENT` secret.

### D3. Information modes — 2026-12-06: triad (Claude's call, delegated by Tom)
Each philosophy runs Quant + AI (structured) + AI (full information),
sharing one quant control.

### D4. AI model and budget — 2026-12-06: as recommended
One pinned mid-tier Claude model for research and decisions, batch API,
hard cap £30 a month to start, revisited after the first two rounds'
measured costs.

### D7. Experiment defaults — 2026-12-06: as proposed
* £100,000 a portfolio; constraints as SPEC §12.
* Drift bands: trim above 12% a name, 35% a sector, at the next weekly round.
* Costs: £0 commission, half-spread 5/10/25 bp by liquidity, 5 bp slippage,
  0.15% FX fee (every US trade, since portfolios are in GBP), 15% US
  dividend withholding. UK stamp duty stays in the engine but never applies
  to a US-only universe.
* Cash earns SONIA in every portfolio.
* Weekly round: Friday close data → Monday open fills.

### D8. Benchmarks — 2026-12-06: US focus
Tom: "we are only doing US for now". So all accumulating (dividends
reinvested, fees in the price), priced in GBP:
* **Primary: S&P 500 — Vanguard S&P 500 Acc (VUAG).** Every Buffett
  portfolio is measured against this.
* Global equities: Vanguard FTSE All-World Acc (VWRP), kept as a secondary
  reference because it costs nothing extra.
* Cash: SONIA compounded daily.
* UK equity benchmark: **dropped** for now; returns with a UK universe.
