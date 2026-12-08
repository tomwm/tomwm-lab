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
* An experiment may hold several AI configs side by side (D17); configs
  that share research take turns and share its cost.

## 8. Version 2 (D12)

`buffett-ai@2` pins `buffett-ai-prompts@2` (`src/ai/prompts-v2.ts`); the
stage picks the prompt set and schemas from the config
(`src/ai/prompt-sets.ts`), so v1 experiments keep asking exactly what they
asked. Experiments name their AI config: `--ai=buffett-ai@2`.

| Area | v1 | v2 |
|---|---|---|
| Research memory | written afresh each week | sees its previous report (same prompts and mode); must explain a fair-value move over 10% or a changed recommendation; gives an expected annual return |
| Metric definitions | margin of safety described as upside (wrong) | definitions match `metrics.ts`; FCF and earnings yields flagged as EV-based |
| Holdings | value and weight | plus cost basis, gain in £ and %, first purchase |
| Cash | no policy | 10% hurdle for buys and adds; cash plan; **25% cap** enforced by rule (`topUpToCashCap`) |
| Reversals | free | must name the new fact, price or assumption (checked) |
| Deferrals | free | missing fact, source and review date (checked) |
| Thesis reviews | intact / weakened / broken + note | plus fresh-evidence flag and each invalidation condition checked |
| Agreement | action matches | action and size match |

A failed check (below the hurdle, an unexplained reversal, a deferral
without a date, a cash plan over the cap) gets the usual one retry, then
the arm holds.

**Cash cap.** After validation, if cash would end above 25%, the excess
(aiming half a point under) tops up the AI's buy/add/hold names in order
of expected return to the position and sector caps, then shortlist names
the AI didn't avoid, defer or sell, in quant rank order (new names still
count against the per-round limit). The trades are validated again and
marked `V_cash_cap` in the journal. Deviations compare only what the AI
asked for, so rule top-ups are never AI selections or allocations.

**Cash effect** (`src/jobs/attribution.ts`): actual value minus a series
that chains the book's holdings return (net of trades, dividends
included) as if cash were always invested pro rata. Shown on the AI arms
page and in the review pack, for each AI arm and the quant.

## 9. Version 3 (D13)

`buffett-ai@3` pins `buffett-ai-prompts@3` (`src/ai/prompts-v3.ts`) and
adds a `sizing` block to the config. The arithmetic is in
`src/engine/returns.ts`, a pure module with its own tests.

| Area | v2 | v3 |
|---|---|---|
| Expected return | stated by the model | computed by code from `returnInputs` at the snapshot price; stored on the report and each position as `computed` |
| Hurdle | tested on the stated number | tested on the computed number |
| Sizing | 10% position cap only | cap by downside to `bearValuePerShare` (10 / 7 / 5 / 3%), 5% under confidence 0.5; cuts noted in the validator notes |
| Decision input | metrics and research digests | plus `numbers` per name: price vs fair value, computed return, downside, size cap, current weight, £ room |
| Departing from research | free | own inputs that move the return over 2 points need `differsFromResearch` (checked) |
| Holdings below the hurdle | free to keep | code-computed `switchCandidates`, each answered in `switchDecisions` (checked) |
| Thesis conditions | invalidation conditions | plus research's early warnings, as "Early warning: …" |

Positions may leave `returnInputs` and `bearValuePerShare` null to use
research's. A buy, add or hold with no inputs anywhere fails the check.
Switch candidates use research's computed returns and a round-trip cost of
twice the validator's cost rate (FX fee, widest half-spread, slippage).

## 10. Version 4 (D14)

`buffett-ai@4` pins `buffett-ai-prompts@4`: v3's research prompt word for
word (its `researchVersion` is `buffett-ai-prompts@3`) and v3's decision
prompt with a cash policy in which **the cap wins over the hurdle**. The
v3 text is generated by the same function with `capWins` off and is
unchanged byte for byte.

What the cap-wins rule does, in `writeBook` (`src/jobs/ai.ts`):

1. Sizing cuts (v3).
2. Hurdle cuts: holdings kept, trims, and buys or adds at or above the
   hurdle count as invested first; buys and adds below the hurdle share
   what is left up to 1 − cap, best computed return first. Cuts are noted.
3. Validation, then the cash-cap top-up in this order: the AI's buy, add
   and hold names by computed return; unrejected shortlist names by
   computed return; names the AI avoided or deferred. Each within its
   sizing cap, the position and sector caps and the per-round limits.

The checks no longer fail a decision for a cash plan over the cap, a buy
below the hurdle, a missing computed return, or an unknown security.
They still fail it for the form of the answer: a missing or duplicated
name, an unexplained reversal or deferral, an unexplained departure from
research's inputs, or an unanswered switch candidate.

**Research keys.** v1–v3 key research on the whole config's hash; v4 keys
it on the research prompt version, model, provider, research and document
settings and shortlist size (`researchSuffix`), so a decision-side change
reuses research. `npm run job -- copy-research --from=<config> --to=<config>`
copies stored reports to a new key, and refuses unless both configs
research and size identically. Copies keep their usage record, so their
cost stays with the arms that paid for it.

## 11. Version 5 (D15)

`buffett-ai@5` pins `buffett-ai-prompts@5`: v4's prompt plus two passages
(the extra numbers, and the new switching rule), generated by the same
function, so the v3 and v4 texts are unchanged. Same research key as v4.

| Area | v4 | v5 |
|---|---|---|
| Switch candidates | holdings below the hurdle vs the best unheld name above it, gap > one round trip | every holding vs the best feasible alternative at any return, ≥3% more terminal wealth over the holding's horizon after a round trip (`switchCandidatesV5`) |
| Numbers per name | return, downside, size cap, room | plus current vs exit multiple, `returnFromMultiple`, `priceForHurdle`, dividend per share and cover, `bearLossGbpAtSizeCap`, `bearLossGbpNow` |
| Language | "expected return" | "base-case return": one scenario, not a probability-weighted expectation |

From this version on (and for v4 runs from now), each journal row stores
`origin` (who chose the trade and why) and `requestedGbp` (the AI's ask
before sizing, hurdle or validator cuts). The review pack derives both for
older rows.

## 12. Version 6: fully invested (D16)

`buffett-ai@6` pins `buffett-ai-prompts@6`: v5's prompt with a different
cash passage (fully invested, no return hurdle), generated by the same
function, so v3–v5's texts are unchanged. The config sets
`cash.hurdleAnnualReturn` to 0 and `cash.maxCashWeight` to 0.02, so the
existing cap-wins machinery keeps it invested: only names with a negative
base case count as "below the hurdle", and the top-up invests anything
above 2%. Same research key as v4 and v5.

| Arm | Cash | What it tests |
|---|---|---|
| Buffett Quant | ~0% | the baseline |
| Buffett AI v6 (fully invested) | ≤2% | stock selection alone |
| Buffett AI v5 (dry powder) | ~25% unless more names clear 10% | selection plus holding cash to deploy after falls |

