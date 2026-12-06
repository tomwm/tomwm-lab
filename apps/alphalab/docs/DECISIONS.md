# AlphaLab — Decisions

Open decisions first. When Tom decides one, move it to "Decided" with the
date and the answer, and update ARCHITECTURE.md if it changes anything.

## Open

### D9. Buffett Quant rule E4 when interest expense isn't reported
Found on real data (snapshot 2026-12-04): 27 of 409 non-financial companies
don't report interest expense as its own line (Apple, Texas Instruments,
Exxon, Boeing, Disney, General Dynamics among them). As written, E4
("interest coverage ≥ 5, or no debt") fails them all for missing data, which
would quietly exclude several obvious quality names.
* **Proposed:** when interest expense isn't reported, E4 is judged on net
  debt / EBITDA ≤ 1.5 alone (half the normal ceiling), and the decision
  record notes that the interest test couldn't be applied.
* Alternative: keep E4 as written and accept the exclusions.


## Decided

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
