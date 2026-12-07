# Buffett AI (Phase 4)

The AI arms of the Buffett triad (ARCHITECTURE §5.1–5.2, SPEC §10–11, §14–15).
Config: `src/strategies/ai/buffett-ai@1.json`. Code: `src/ai/*`,
`src/engine/constraints.ts`, `src/engine/interventions.ts`, `src/jobs/ai.ts`.

## 1. Arms

| Portfolio | Reads | Compared with |
|---|---|---|
| Buffett Quant (`buffett-quant@2`) | snapshot | benchmarks |
| Buffett AI v1, structured data | snapshot metrics, ranking, research written from them | the quant: value of reasoning |
| Buffett AI v1, full information | the above plus filing text | the quant: reasoning and reading; the structured arm: reading alone (H8) |

Created with `npm run job -- experiment ... --ai`. Each AI portfolio stores a
frozen copy of its AI config and the config's hash, so editing the file later
can't change a running experiment; a change is a new version (`buffett-ai@2`).

## 2. Model and money (D4)

* One pinned model, `claude-sonnet-5-5`, for research and decisions;
  adaptive thinking, effort `medium` for research and `high` for decisions;
  structured JSON outputs, checked again with Zod (the API drops numeric bounds).
* Weekly rounds use the Message Batches API (half price). `advance --sync`
  calls directly, at full price, for small runs. Retries are always direct.
* **No server-side model fallback.** If the pinned model refuses, a
  different model answering would change the experiment without anyone
  noticing. A refusal is an invalid answer; the arm holds that round.
* Budget: £30 a calendar month (UTC), counted from real spend across all
  experiments. Before a round, the stage estimates an upper bound (every call
  using all its output tokens). If spend so far plus that bound would pass
  the cap, the AI round is skipped and recorded; the quant arm still trades.
* Cost of a call is split equally among the portfolios that read it.
  Measured on the mock run: about 560k input tokens a round. Expected real
  cost in batch mode: roughly £1.50 a round.

## 3. A round

1. The quant round runs as before. For each AI book it also records
   `quant_rec[A]`: what the rules would do with the AI's own holdings.
2. **Research.** One report per (security, snapshot, mode, config) for the
   shortlist (top 25 eligible by rank), the AI's holdings and the quant's
   recommendations. Reports are shared and cached; the structured arm's
   reports never see filings.
3. **Decision.** Each AI book gets its holdings, cash, `quant_rec[A]`, the
   shortlist with research digests, its open theses and its recent
   decisions. It must answer for every holding and every recommendation.
   Actions: buy, add, hold, trim, sell, avoid, defer, with a target weight,
   rationale, evidence, expected benefit, risks, confidence and grounds.
4. **Check.** Schema plus rules a schema can't express (no unknown names, no
   selling what isn't held, every required name answered). One retry with
   the reasons; still invalid → the arm holds and the round is flagged.
   Drift trims still apply to a holding arm, as to every arm.
5. **Validate** (pure, `validate()`): no shorting or leverage; 10% a company
   and 30% a sector at purchase; trims above 12% / 35% back to 10% / 30%;
   25 holdings; £1,000 minimum; 4 new positions and 4 exits a round after
   the first; new positions only from the shortlist; cash after an
   allowance for costs (FX fee, widest spread, slippage); the pause switch.
   Every cut and rejection is stored with the decision.
6. **Record.** Orders (same ids and execution engine as the quant), the
   journal, interventions, counterfactuals, theses and thesis reviews.

The stage is resumable: `ai_round_state` records research and decision batch
handles. `advance` stops at the Friday until the batch is back, so Monday's
fills always have the AI's orders. A failed stage (say, bad credentials)
stops the run and is retried on the next `advance`.

## 4. Interventions

Compared per security with `quant_rec[A]`, after validation:

| Quant | AI | Kind |
|---|---|---|
| buy | no buy | rejection (timing if the AI said defer) |
| buy | buy, size differs by > max(£1,000, 25%) | allocation |
| — | buy | selection |
| sell | keep | retention (timing if deferred) |
| sell | partial | allocation |
| trim | sell | exit |
| hold | sell | exit |
| hold / trim | different trim or add | allocation |

If the AI agreed and only the validator changed the trade, it isn't an
intervention. Grounds (valuation, risk, quality, other) are the AI's own.

## 5. Shadow book

Each intervention stores the AI trade minus the quant trade (GBP, signed).
At +30, +90 and +180 days from the execution session it is marked to market:
GBP total return from that session's open (dividends net of withholding)
against SONIA over the same days. Trading costs are excluded. These are
decision-level estimates: they overlap and are never added to portfolio
returns.

A rejection, deferral or retention that continues the same call from the
round before (the quant recommends PAYX for the AI's book every week the AI
doesn't hold it) is a *repeat*: shown, but left out of totals, since its
exposure overlaps the first entry of the run.

## 5a. Review pack

`/ai/export?experiment=<id>` (the "Export for review" button) or
`npm run job -- export --experiment=<id>` (writes `data/exports/`) produces
one Markdown file for an outside reviewer: performance with interest and
dividends, holdings, each round's shortlist, quant recommendations, the AI's
decisions, its requested sizes and what was ordered or filled, deviations
with repeats marked, theses, fills, cost by round, metric definitions and
the sign conventions.

## 6. Filing text (full-information arm)

From EDGAR (D5 contact): the latest 10-K's Business, Risk Factors and MD&A;
the latest 10-Q's MD&A and risk updates (if filed after the 10-K); up to five
8-Ks from the last 120 days (items and the first 6,000 characters). Only
filings made before the round's as-of date. Sections are cut at 16,000
characters. 8-K exhibits, where press releases usually sit, are not read.
Filing text is wrapped as untrusted data, and the model has no tools.

## 7. Known limits

* The model's background knowledge is available to both AI arms and can't
  be removed; it is told to cite it as "background" and not to use anything
  after the as-of date. Rounds before the model's training cutoff could leak
  hindsight, so only forward runs count as evidence.
* Research is redone every week (each snapshot is new). Cheap enough under
  the cap; a cross-week cache is possible later.
* One AI config per experiment for now.
