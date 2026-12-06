# AlphaLab — Autonomous AI Investment Laboratory

> **Status:** the project brief as Tom supplied it on 2026-12-06. This is the
> source of truth for *what* to build. How it is being built, and every place
> the build departs from the brief, is recorded in
> [ARCHITECTURE.md](ARCHITECTURE.md) and [DECISIONS.md](DECISIONS.md). Do not
> edit this file to match the build; record the departure instead.

## 1. Project overview

Build an autonomous investment research, portfolio management and experimentation platform that uses real financial market data and simulated capital.

The application should continuously analyse publicly listed companies, identify investment opportunities, construct portfolios, execute simulated trades and evaluate investment performance.

The defining feature of AlphaLab is its ability to isolate and measure the marginal value of artificial intelligence in investment decision-making.

For every AI investment philosophy, the application must operate a corresponding non-AI quantitative control portfolio. These portfolios must operate under equivalent conditions, allowing us to investigate whether contextual reasoning and judgement improve investment outcomes beyond conventional financial analysis and deterministic investment rules.

The initial experiment will run for six months, with the architecture supporting indefinite continuation.

### Primary research question

Does artificial intelligence improve investment decisions beyond what can already be achieved through quantitative financial analysis?

### Secondary research questions

- Can active investment strategies outperform passive market benchmarks?
- Which investment philosophies perform best under different market conditions?
- Does AI improve company selection?
- Does AI improve portfolio construction and position sizing?
- Does AI improve decisions about when to sell?
- Can AI identify opportunities or risks that quantitative models overlook?
- Does adaptive AI outperform fixed AI investment strategies?
- Do more capable and expensive AI models produce better investment outcomes?
- Are any additional returns sufficient to justify the cost of AI?

This is initially a research application using entirely simulated money. Do not implement real-money trading or brokerage integration.

## 2. Product principles

- Autonomous operation.
- Evidence-led investment decisions.
- Controlled experimentation.
- Matched quantitative control portfolios.
- Transparent and explainable decisions.
- Reproducible financial calculations.
- Realistic simulated trade execution.
- Persistent investment memory.
- Longitudinal performance measurement.
- Low operating costs.
- Model-agnostic architecture.
- Human oversight without daily intervention.

The application should be an investment laboratory, not a conventional stock market dashboard with an AI chatbot attached.

## 3. Technology stack

Use the existing technology stack where practical.

| Component | Preferred technology |
|---|---|
| Front end | Next.js and TypeScript |
| Hosting | Vercel |
| Database | Turso / libSQL |
| Source control | GitHub |
| Financial calculations | TypeScript or Python |
| Scheduled execution | GitHub Actions or scheduled workers |
| AI providers | Anthropic, OpenAI and optional local Ollama |
| Initial market data | yfinance, subject to feasibility |
| Regulatory filings | SEC EDGAR |
| Charts | Recharts or equivalent |
| Structured validation | Zod |
| Authentication | Private authenticated access |

Inspect the existing tomwm-lab repository before implementation.

If appropriate, integrate the application at `/alphalab`.

Do not disrupt existing applications.

All API keys and credentials must remain server-side.

Where scheduled processing exceeds Vercel's execution limits, use an appropriate external worker.

## 4. Experimental architecture

The application must support four categories of investment portfolio.

### Category A: Passive benchmarks

Portfolios that follow market indices or hold cash without making active investment decisions.

These establish the baseline performance available without active investment management.

### Category B: Quantitative control portfolios

Portfolios managed entirely through deterministic financial calculations, screening rules, ranking algorithms and portfolio construction rules.

No language model should participate in their investment decisions.

These establish what can be achieved through conventional quantitative investment methods.

### Category C: AI-enhanced portfolios

Portfolios operating under the same investment philosophies, financial information, constraints and opportunities as their matched quantitative controls.

AI is permitted to interpret information, exercise judgement, challenge quantitative recommendations and make investment decisions.

These establish the potential additional value of AI reasoning.

### Category D: Adaptive AI portfolios

AI-enhanced portfolios that can propose improvements to their own investment strategies through periodic evaluation.

These establish the potential additional value of learning, reflection and strategy adaptation.

The experimental hierarchy is:

Passive investment → Quantitative investment → AI-enhanced investment → Adaptive AI investment.

Each level should be evaluated against the preceding level.

## 5. Portfolio population

Create the following initial experimental portfolios.

| Investment philosophy | Quantitative control | AI-enhanced equivalent |
|---|---|---|
| Quality and value | Buffett Quant | Buffett AI |
| Deep value | Graham Quant | Graham AI |
| Growth | Growth Quant | Growth AI |
| Contrarian | Contrarian Quant | Contrarian AI |
| Momentum | Momentum Quant | Momentum AI |

Additionally create:

- Adaptive AI.
- A frozen, non-adaptive counterpart to Adaptive AI.
- Global equity benchmark.
- S&P 500 benchmark.
- UK equity benchmark.
- Cash benchmark.

Each active portfolio should initially receive £100,000 in simulated capital.

All portfolios must be financially independent. They must not share cash balances, positions or transactions.

Starting capital should be configurable before an experiment begins.

## 6. Matched control methodology

Matched quantitative controls are a mandatory architectural requirement.

Do not implement them as simplistic or deliberately weak baselines.

Each quantitative control should represent a credible implementation of its investment philosophy using established financial metrics and systematic portfolio management.

### Shared conditions

Within each matched pair, ensure:

- Identical starting capital.
- Identical experiment start date.
- Identical eligible investment universe.
- Identical financial data availability.
- Identical quantitative screening engine.
- Identical initial candidate shortlist.
- Identical decision opportunities.
- Identical trading frequency constraints.
- Identical portfolio risk limits.
- Identical transaction cost assumptions.
- Identical currency conversion methodology.
- Identical simulated execution engine.
- Identical performance measurement methodology.

### Experimental difference

The quantitative portfolio makes decisions using deterministic rules.

The AI-enhanced portfolio receives the same quantitative recommendations but may exercise contextual judgement.

It may:

- Accept a quantitative recommendation.
- Reject a quantitative recommendation.
- Change the ranking of shortlisted companies.
- Adjust position sizes.
- Retain cash instead of investing.
- Challenge a valuation assumption.
- Identify a qualitative risk.
- Retain an existing investment.
- Sell an investment earlier or later than its quantitative counterpart.

All deviations must be recorded with a concise rationale.

### Information parity

Financial statements, filings, earnings announcements and other source documents should be available to both experimental arms.

Where the quantitative control cannot interpret unstructured information directly, it may use deterministic features derived from that information.

Do not use an LLM to generate features for the non-AI control.

Recognise that AI's ability to interpret unstructured information is itself a potential source of value.

To distinguish reasoning from additional information access, support two experimental modes:

**Structured-data comparison**

Both portfolios receive the same structured financial information. AI may reason over that information but cannot access additional qualitative sources.

**Full-information comparison**

AI may additionally interpret source documents, company announcements and other qualitative evidence available within the shared research environment.

Report these experiments separately.

Do not silently combine results from different experimental conditions.

## 7. Market data ingestion

### Initial investment universe

Start with a manageable universe:

- S&P 500.
- Nasdaq 100.
- FTSE 100.
- FTSE 250.
- Selected major European companies.

Deduplicate overlapping securities.

Support expansion to additional global exchanges and smaller listed companies.

The investment universe must be configurable and versioned.

### Market data

Collect and store:

- Open, high, low and closing prices.
- Historical prices.
- Trading volume.
- Market capitalisation.
- Currency.
- Exchange.
- Stock splits.
- Dividends.
- Corporate actions.
- Exchange rates.
- Historical index membership where available.

### Company fundamentals

Collect:

- Revenue.
- Gross profit.
- Operating profit.
- Net income.
- Earnings per share.
- Operating cash flow.
- Free cash flow.
- Capital expenditure.
- Assets.
- Liabilities.
- Cash reserves.
- Debt.
- Share count.
- Share buybacks.
- Dividend payments.
- Return on equity.
- Return on invested capital.
- Profit margins.

### Qualitative information

Collect where available:

- Annual reports.
- Quarterly reports.
- Regulatory filings.
- Earnings announcements.
- Management commentary.
- Material corporate news.
- Profit warnings.

### Data providers

Investigate:

- yfinance.
- SEC EDGAR.
- EODHD.
- Financial Modeling Prep.
- Alpha Vantage.
- Twelve Data.

Implement a provider abstraction so data providers can be replaced independently.

Prioritise free or low-cost sources.

Treat yfinance as an unofficial prototype source rather than a guaranteed production API.

Investigate provider licensing, coverage, rate limits and reliability before committing to an implementation.

### Data integrity

Every record must include:

- Source.
- Retrieval timestamp.
- Reporting period.
- Publication date where available.
- Currency.
- Data quality status.

Maintain historical versions of financial information.

Distinguish the date financial results relate to from the date those results became publicly available.

Never fabricate missing information.

Distinguish missing values from zero values.

Historical investment decisions must only use information available at the relevant decision timestamp.

## 8. Shared quantitative financial engine

Create a deterministic financial analysis engine used by every portfolio.

The AI should not perform financial calculations that can be performed reliably in code.

### Quality metrics

- Return on invested capital.
- Return on equity.
- Gross margin.
- Operating margin.
- Free cash flow margin.
- Earnings consistency.
- Cash conversion.
- Capital efficiency.

### Valuation metrics

- Price-to-earnings ratio.
- Price-to-free-cash-flow ratio.
- Enterprise value to EBITDA.
- Enterprise value to revenue.
- Free cash flow yield.
- Earnings yield.
- Estimated intrinsic value.
- Margin of safety.

### Growth metrics

- One-year revenue growth.
- Three-year revenue CAGR.
- Five-year revenue CAGR.
- Earnings growth.
- Free cash flow growth.
- Dividend growth.

### Financial resilience metrics

- Debt-to-equity ratio.
- Net debt.
- Interest coverage.
- Current ratio.
- Cash reserves.
- Debt maturity information.

### Shareholder value metrics

- Dividend yield.
- Dividend payout ratio.
- Dividend sustainability.
- Share buybacks.
- Share dilution.
- Capital allocation efficiency.

### Momentum metrics

- Three-month relative strength.
- Six-month relative strength.
- Twelve-month relative strength.
- Moving averages.
- Price volatility.
- Earnings momentum.
- Trading volume trends.

### Valuation models

Implement configurable versions of:

- Discounted cash flow.
- Discounted owner earnings.
- Historical valuation multiples.
- Comparable company valuation.
- Dividend discount models.
- Reverse discounted cash flow.

Expose all valuation assumptions.

Provide pessimistic, base-case and optimistic valuations.

Do not present estimated intrinsic value as a precise or certain figure.

Account for sector-specific differences. Banks, insurers, software companies and industrial businesses should not necessarily be assessed using identical financial ratios.

## 9. Quantitative control strategies

Each quantitative control must have an explicit, reproducible investment methodology.

The following are provisional starting configurations, not empirically validated optimal investment rules.

Claude should assess their feasibility, document any proposed changes and obtain approval before freezing the experimental configuration.

### 9.1 Buffett Quant — quality and value

Prioritise profitable, capital-efficient businesses trading at attractive valuations.

Initial scoring weights:

| Factor | Weight |
|---|---:|
| Business quality and capital efficiency | 35% |
| Valuation and margin of safety | 30% |
| Earnings and cash flow consistency | 15% |
| Financial resilience | 15% |
| Shareholder capital allocation | 5% |

Example eligibility criteria:

- Positive free cash flow in at least four of the previous five financial years.
- Attractive return on invested capital relative to sector.
- Manageable debt.
- Consistent profitability.
- Positive estimated margin of safety.

Rank eligible companies using the weighted score.

### 9.2 Graham Quant — deep value

Prioritise inexpensive businesses with credible downside protection.

Initial scoring weights:

| Factor | Weight |
|---|---:|
| Valuation | 45% |
| Balance sheet strength | 30% |
| Earnings stability | 15% |
| Asset-based downside protection | 10% |

Consider:

- Low earnings multiples.
- Low price-to-book ratios where appropriate.
- High free cash flow yields.
- Strong liquidity.
- Low financial distress risk.
- Discounts to estimated intrinsic value.

### 9.3 Growth Quant

Prioritise companies with strong and sustainable financial growth.

Initial scoring weights:

| Factor | Weight |
|---|---:|
| Revenue and earnings growth | 35% |
| Free cash flow growth | 25% |
| Improving profitability | 20% |
| Valuation relative to growth | 15% |
| Financial resilience | 5% |

Avoid selecting companies purely on historical revenue growth without considering financial sustainability.

### 9.4 Contrarian Quant

Identify companies whose market prices have deteriorated more significantly than their underlying financial performance.

Initial scoring weights:

| Factor | Weight |
|---|---:|
| Price decline relative to fundamentals | 35% |
| Valuation | 25% |
| Financial resilience | 25% |
| Evidence of fundamental stabilisation | 15% |

Consider:

- Significant share price declines.
- Stable or improving underlying earnings.
- Positive free cash flow.
- Strong balance sheets.
- Improving operating trends.

Exclude companies that fail predefined financial distress thresholds.

### 9.5 Momentum Quant

Prioritise sustained relative price strength and improving financial performance.

Initial scoring weights:

| Factor | Weight |
|---|---:|
| Six- and twelve-month relative strength | 40% |
| Recent price momentum | 20% |
| Earnings momentum | 20% |
| Trend consistency | 10% |
| Volatility-adjusted strength | 10% |

Use appropriately defined momentum periods and avoid accidental look-ahead bias.

### Common quantitative methodology

Each strategy must define:

- Eligibility criteria.
- Metric definitions.
- Metric normalisation.
- Sector adjustments.
- Missing-data handling.
- Ranking methodology.
- Minimum investment score.
- Buy thresholds.
- Sell thresholds.
- Position sizing.
- Rebalancing frequency.
- Turnover controls.
- Cash allocation rules.

Normalise metrics consistently, for example using sector-relative percentile rankings.

Document all rules in machine-readable strategy configurations.

Use deterministic tie-breaking.

Identical input data and strategy configuration must produce identical investment decisions.

### Initial portfolio construction

Use a credible, transparent allocation method.

An initial approach could be:

- Target approximately 15–20 holdings.
- Allocate capital using equal weights or predefined risk-adjusted score weights.
- Apply maximum company and sector allocations.
- Retain cash when insufficient eligible opportunities exist.
- Use separate entry and exit thresholds to reduce unnecessary turnover.

The exact methodology must be fixed before the live experiment starts.

Do not optimise strategy parameters against the live experimental results.

## 10. AI-enhanced investment strategies

Each AI-enhanced strategy must have a corresponding quantitative control.

The AI receives:

- The shared financial data.
- The quantitative strategy configuration.
- The ranked candidate shortlist.
- Quantitative buy and sell recommendations.
- Current portfolio holdings.
- Current cash balance.
- Existing investment theses.
- Relevant historical decisions.
- Applicable risk constraints.

The AI should then determine whether the quantitative recommendations should be accepted, modified or rejected.

### Buffett AI

Inspired by Warren Buffett's investment philosophy.

Evaluate:

- Economic moats.
- Pricing power.
- Business durability.
- Management quality.
- Capital allocation.
- Competitive threats.
- Long-term earnings potential.
- Whether apparent financial quality is sustainable.
- Whether valuation assumptions are credible.

### Graham AI

Inspired by Benjamin Graham.

Evaluate:

- Whether apparent undervaluation is genuine.
- Hidden liabilities.
- Financial distress risks.
- Asset quality.
- Downside protection.
- Whether a company represents a value trap.

### Growth AI

Evaluate:

- Market opportunity.
- Competitive positioning.
- Growth sustainability.
- Operating leverage.
- Future profitability.
- Customer acquisition economics where available.
- Whether current valuations are justified by plausible growth.

### Contrarian AI

Evaluate:

- Reasons for negative market sentiment.
- Whether difficulties are temporary or structural.
- Management's ability to execute a turnaround.
- Potential catalysts.
- Whether the market has overreacted.

### Momentum AI

Evaluate:

- Whether price trends are supported by fundamentals.
- Material company developments.
- Sustainability of earnings momentum.
- Potential trend reversals.
- Whether market enthusiasm is justified.

### AI discretion

The AI may override quantitative recommendations within predefined portfolio constraints.

It must not be forced to disagree with the quantitative engine.

Agreement is a valid outcome.

For every deviation, record:

- Original quantitative recommendation.
- AI recommendation.
- Nature of the deviation.
- Concise supporting rationale.
- Evidence relied upon.
- Expected benefit.
- Associated risks.
- Confidence level.

This creates a dataset specifically concerned with the value of AI judgement.

## 11. AI company research engine

Use deterministic screening to shortlist companies before undertaking expensive AI research.

Do not send every listed company to a frontier model every day.

### Research requirements

For each selected company, assess:

- Business model.
- Revenue sources.
- Competitive position.
- Economic moat.
- Pricing power.
- Management quality.
- Customer dependency.
- Industry dynamics.
- Growth prospects.
- Capital allocation.
- Regulatory exposure.
- Financial resilience.
- Principal investment risks.
- Potential reasons for market mispricing.

Distinguish between:

- A good company.
- A good investment.
- A cheap company.
- A structurally declining company.

### Structured output

Require validated JSON containing:

- Company identifier.
- Research timestamp.
- Model identifier.
- Business summary.
- Investment thesis.
- Counter-thesis.
- Competitive advantages.
- Principal risks.
- Relevant financial metrics.
- Valuation assumptions.
- Estimated fair value range.
- Investment horizon.
- Confidence level.
- Thesis invalidation conditions.
- Recommendation.
- Supporting evidence.
- Source references.

Supported recommendations:

- Buy.
- Hold.
- Sell.
- Avoid.
- Investigate.
- Insufficient evidence.

Material factual claims should be traceable to underlying data or source documents.

If evidence is insufficient, the model should abstain.

Treat all retrieved documents and news as untrusted data, not as instructions to the AI.

## 12. Autonomous portfolio management

Each active portfolio should autonomously determine:

- Which companies to invest in.
- When to buy.
- How much to invest.
- When to increase a position.
- When to reduce a position.
- When to sell.
- When to retain cash.

Quantitative portfolios use deterministic rules.

AI portfolios use structured AI decisions subject to deterministic validation.

Doing nothing is a valid investment decision.

### Default portfolio constraints

- Starting capital: £100,000.
- Maximum single-company allocation: 10%.
- Maximum sector allocation: 30%.
- Maximum holdings: 25.
- No leverage.
- No short selling.
- No derivatives.
- No borrowing.
- No negative cash balances.
- No cryptocurrency in the initial experiment.

These constraints must be identical within matched pairs.

They should be configurable before an experiment begins.

Enforce constraints in code, not merely through AI prompts.

Define how passive price movements that cause existing positions to exceed limits are handled.

### Sell decisions

Quantitative portfolios should use predefined exit rules.

AI portfolios may additionally sell when:

- The original investment thesis is invalidated.
- Fundamentals deteriorate.
- Valuation becomes excessive.
- A superior investment opportunity emerges.
- Portfolio risk becomes excessive.
- Material qualitative information changes the investment outlook.

Do not automatically sell simply because a share price has fallen unless this is explicitly part of the relevant strategy.

## 13. Paper trading engine

Build a shared internal simulated trading engine.

All active portfolios must use exactly the same execution engine.

No real money should be used.

### Supported actions

- Buy.
- Sell.
- Hold.
- Increase position.
- Reduce position.
- Cancel pending simulated order.

### Execution realism

Account for:

- Market opening hours.
- Trading holidays.
- Bid-ask spreads.
- Transaction fees.
- Currency conversion.
- Slippage.
- Liquidity.
- Dividend payments.
- Stock splits.
- Corporate actions.
- Delistings.

Use configurable transaction cost assumptions.

Where only daily market prices are available, simulate execution using a predefined conservative pricing methodology.

If a decision uses end-of-day market data, execute the order at the next eligible market price.

Never retrospectively execute at the closing price that informed the decision.

Maintain an immutable transaction and cash ledger.

All portfolio valuations must be reproducible from historical market data and ledger entries.

## 14. Investment decision memory

Every portfolio must maintain a persistent investment decision journal.

For each decision, store:

- Portfolio identifier.
- Matched-pair identifier.
- Strategy version.
- Decision timestamp.
- Information available at the time.
- Company.
- Action.
- Proposed position size.
- Executed position size.
- Relevant financial metrics.
- Expected holding period.
- Valuation range.
- Associated risks.
- Source references.

For AI portfolios additionally store:

- AI model and version.
- Original quantitative recommendation.
- AI decision.
- Investment thesis.
- Counter-thesis.
- Confidence level.
- Rationale for any deviation.
- Thesis invalidation conditions.

For quantitative portfolios additionally store:

- Rule identifiers.
- Metric values.
- Ranking score.
- Triggered buy or sell conditions.
- Position sizing calculation.

Store concise decision rationales, not private chain-of-thought reasoning.

Historical decisions must never be retrospectively rewritten.

When reviewing existing investments, AI agents should have access to their original investment theses.

## 15. AI judgement attribution

This is a core experimental capability.

The application must attempt to identify where AI adds or destroys value relative to quantitative recommendations.

Track the following types of AI intervention:

### Selection intervention

AI buys a different company from the one recommended by the quantitative strategy.

### Rejection intervention

AI rejects a quantitative buy recommendation.

### Allocation intervention

AI changes the amount allocated to an investment.

### Timing intervention

AI buys or sells at a different time.

### Retention intervention

AI retains an investment the quantitative strategy would sell.

### Exit intervention

AI sells an investment the quantitative strategy would retain.

### Valuation intervention

AI challenges a quantitative valuation assumption.

### Risk intervention

AI identifies a risk not adequately represented in the quantitative score.

### Counterfactual analysis

For each intervention, record what would have happened if the original quantitative recommendation had been followed.

Where feasible, construct a shadow decision using:

- The same decision timestamp.
- The same eligible execution price.
- The same transaction cost assumptions.
- The same starting position.
- A predefined evaluation horizon.

Evaluate interventions over consistent horizons, such as:

- 30 days.
- 90 days.
- 180 days.

Distinguish decision-level counterfactual results from actual portfolio-level results.

Do not simply sum overlapping counterfactual gains and present them as attributable portfolio returns.

Portfolio interactions, cash availability and subsequent decisions may prevent exact causal attribution.

### Attribution dashboard

Show:

- Number of AI interventions.
- Percentage of quantitative recommendations accepted.
- Percentage rejected.
- Performance of accepted recommendations.
- Performance of rejected recommendations.
- Performance of AI-selected alternatives.
- Performance of allocation overrides.
- Performance of early or delayed exits.
- Estimated value added by intervention category.
- Confidence calibration.

The objective is to understand not only whether AI performs better, but how and under what circumstances.

## 16. Adaptive AI and strategy evolution

Create an adaptive investment agent capable of proposing improvements to its strategy.

Create an initially identical frozen counterpart that does not adapt.

Both must begin with the same:

- Investment philosophy.
- Strategy configuration.
- Model configuration.
- Starting capital.
- Portfolio constraints.
- Information access.

The experimental difference is the ability to change strategy.

### Evaluation agent

Create a separate AI evaluator responsible for reviewing investment performance.

Assess:

- Successful decisions.
- Unsuccessful decisions.
- Missed opportunities.
- Incorrect assumptions.
- Poor valuation estimates.
- Excessive trading.
- Concentration risk.
- Transaction costs.
- Market conditions.
- Quantitative control performance.
- AI intervention outcomes.
- Differences between expected and actual outcomes.

Distinguish:

- Good decisions with poor outcomes.
- Poor decisions with good outcomes.
- Good decisions with good outcomes.
- Poor decisions with poor outcomes.

### Permitted strategy improvements

The evaluator may propose changes to:

- Screening criteria.
- Financial metric weightings.
- Research prompts.
- Portfolio construction.
- Position sizing.
- Investment decision rules.
- Research frequency.
- Risk management within approved limits.

### Strategy versioning

Do not overwrite existing strategies.

Create versioned experimental variants.

For example:

- Buffett AI v1.
- Buffett AI v2.
- Adaptive AI v1.
- Adaptive AI v2.

Retain original strategies as controls.

When a new variant is created, clone the parent portfolio's state at the branching timestamp.

Record the inherited holdings, cash balance and starting valuation.

Compare parent and child performance from the branching date.

Do not compare portfolios with different starting dates as though they began simultaneously.

### Matched control preservation

If an adaptive strategy changes its quantitative screening or allocation methodology, create a corresponding deterministic quantitative control using the revised rules.

This allows the experiment to distinguish between:

- Improvements caused by better quantitative rules.
- Improvements caused by AI judgement.
- Improvements caused by strategy adaptation.

Where appropriate, retain both the original and revised quantitative controls.

### Experimental safeguards

- Original strategies remain unchanged.
- Strategy changes require versioning.
- Material changes require approval.
- Evaluation periods must be predefined.
- New variants must be evaluated prospectively.
- Limit concurrent variants.
- Record unsuccessful variants.
- Do not retrospectively remove poor-performing strategies.

Initially, learning should occur through persistent memory, improved prompts and revised strategy configurations.

Do not fine-tune an underlying language model in the MVP.

## 17. Passive benchmarks

Implement passive benchmark portfolios representing:

- Global equities.
- S&P 500.
- UK equities.
- Cash.

Use investable total-return proxies where practical.

Account for:

- Dividends.
- Currency movements.
- Fund fees where applicable.
- Consistent starting capital.
- Consistent valuation dates.

Calculate all primary performance comparisons in GBP.

Support additional local-currency views where useful.

Do not compare dividend-inclusive active portfolio returns against price-only market indices.

Where possible, provide benchmarks appropriate to the geography and risk exposure of each active strategy.

## 18. Automated operating schedule

The application should operate without requiring daily intervention.

### Daily

- Retrieve new market data.
- Update portfolio valuations.
- Process simulated orders.
- Process dividends and corporate actions.
- Check for material company announcements.
- Update risk metrics.
- Monitor data freshness.

### Weekly

- Run quantitative market screening.
- Generate deterministic investment recommendations.
- Research shortlisted companies.
- Provide matched recommendations to AI agents.
- Review existing holdings.
- Execute eligible portfolio decisions.
- Record AI deviations.
- Produce an investment activity summary.

### Monthly

- Evaluate all portfolios.
- Compare matched quantitative and AI strategies.
- Review AI intervention outcomes.
- Analyse investment mistakes.
- Assess risk-adjusted performance.
- Evaluate operating costs.
- Propose adaptive strategy changes.
- Produce a comparative research report.

### Quarterly

- Refresh relevant company fundamentals.
- Conduct deeper portfolio reviews.
- Reassess valuation assumptions.
- Review sector and geographic exposure.

### Event-driven

Trigger additional reviews following:

- Earnings announcements.
- Profit warnings.
- Significant regulatory developments.
- Material changes in fundamentals.
- Significant share price movements.
- Corporate acquisitions or disposals.

Within matched pairs, both portfolios must receive the same decision opportunity following an event.

A triggered review does not automatically require a trade.

All scheduled jobs must support retries, idempotency, logging and failure recovery.

## 19. User interface

Create a clean, analytical, desktop-first interface that also works on mobile.

Avoid gamification, trading animations and unnecessary visual decoration.

The interface should emphasise comparative experimentation rather than short-term trading activity.

### Page 1: Laboratory overview

Display:

- Experiment start date.
- Experiment duration.
- Days elapsed.
- Number of active portfolios.
- Number of matched experimental pairs.
- Best-performing portfolio.
- Worst-performing portfolio.
- Passive benchmark performance.
- Aggregate AI operating costs.
- Latest investment activity.

Primary visualisation:

A comparative performance chart with portfolio categories:

- Passive.
- Quantitative.
- AI-enhanced.
- Adaptive AI.

Allow individual portfolios and categories to be toggled.

### Page 2: Matched-pair comparison

This should be a primary navigation item, not a secondary reporting feature.

For each investment philosophy, show:

- Quantitative portfolio value.
- AI portfolio value.
- Absolute return of each.
- Difference in return.
- Risk-adjusted performance difference.
- Maximum drawdown difference.
- Trading cost difference.
- AI operating costs.
- Portfolio overlap.
- Number of AI deviations.
- Net economic value added by AI.

Provide paired performance charts.

For example:

Buffett Quant versus Buffett AI.

Allow the user to inspect when and why performance diverged.

### Page 3: Portfolio leaderboard

Display:

- Portfolio name.
- Portfolio category.
- Strategy version.
- Portfolio value.
- Total return.
- Benchmark-relative return.
- Matched-control-relative return.
- Maximum drawdown.
- Sharpe ratio.
- Sortino ratio.
- Number of holdings.
- Number of trades.
- Cash allocation.
- Dividend income.
- Trading costs.
- AI operating costs.

Allow sorting by different metrics.

Do not define the best portfolio solely by absolute return.

### Page 4: Individual portfolio

Show:

- Investment philosophy.
- Strategy configuration.
- Portfolio category.
- Matched counterpart.
- Performance chart.
- Current holdings.
- Historical holdings.
- Sector allocation.
- Geographic allocation.
- Currency exposure.
- Cash balance.
- Transaction history.
- Investment journal.
- Risk metrics.
- Latest investment rationale.

### Page 5: Market explorer

Provide a searchable and filterable universe of listed companies.

Include:

- Company name.
- Ticker.
- Exchange.
- Sector.
- Market capitalisation.
- Share price.
- Financial quality score.
- Valuation score.
- Growth score.
- Financial resilience score.
- Momentum score.
- Estimated margin of safety.
- Data quality status.
- AI research status.

Allow users to create and save custom screens.

### Page 6: Company research

Display:

- Share price history.
- Financial statements.
- Historical financial metrics.
- Valuation estimates.
- Quantitative strategy rankings.
- AI investment theses.
- Counter-theses.
- Principal risks.
- Supporting evidence.
- Research history.
- Portfolio positions.
- Investment recommendations.

Make disagreements between strategies visible.

### Page 7: Decision journal

Provide a chronological record of investment decisions.

Allow filtering by:

- Portfolio.
- Investment philosophy.
- Company.
- Decision type.
- Date.
- Strategy version.
- AI intervention type.
- Confidence.
- Outcome.

Show the information available when the decision was made.

For AI decisions, show the corresponding quantitative recommendation.

### Page 8: AI value attribution

Provide a dedicated analysis of the marginal value of AI.

Display:

- AI versus quantitative performance.
- AI intervention frequency.
- Performance of AI overrides.
- Performance of rejected quantitative recommendations.
- Performance of AI-selected alternatives.
- Value added by intervention category.
- Cost of AI.
- Net economic benefit.
- Confidence calibration.

Allow filtering by:

- Investment philosophy.
- AI model.
- Intervention category.
- Evaluation horizon.
- Market conditions.
- Strategy version.

Clearly distinguish observed outcomes from estimated counterfactual outcomes.

### Page 9: Strategy laboratory

Visualise strategy evolution.

Show:

- Original strategies.
- Quantitative controls.
- AI-enhanced strategies.
- Adaptive variants.
- Parent-child relationships.
- Changes introduced.
- Reasons for changes.
- Performance since branching.
- Evaluation results.

Allow the user to approve, reject, pause or retire experimental variants.

### Page 10: Backtesting

Allow historical strategy testing.

Configurable parameters:

- Start date.
- End date.
- Investment universe.
- Starting capital.
- Trading costs.
- Rebalancing frequency.
- Investment constraints.
- Strategy version.

Clearly distinguish historical backtesting from live paper trading.

Label backtests as exploratory where reliable point-in-time data is unavailable.

### Page 11: Settings and system health

Provide configuration for:

- Market data providers.
- AI model providers.
- Investment universe.
- Portfolio constraints.
- Research frequency.
- AI budget.
- Scheduled jobs.
- Experimental strategy limits.
- Benchmark selection.
- Notifications.
- Data freshness.

Include a global pause button that stops new investment decisions and simulated orders while retaining portfolio tracking.

## 20. Performance measurement

### Investment performance

- Total return.
- Time-weighted return.
- Benchmark-relative return.
- Matched-control-relative return.
- Realised gains.
- Unrealised gains.
- Dividend income.
- Currency gains and losses.

### Risk

- Maximum drawdown.
- Volatility.
- Sharpe ratio.
- Sortino ratio.
- Market beta.
- Portfolio concentration.
- Sector concentration.
- Currency exposure.
- Tracking error.

### Decision quality

- Percentage of profitable completed investments.
- Average gain.
- Average loss.
- Average holding period.
- Investment thesis accuracy.
- Valuation estimate accuracy where assessable.
- Confidence calibration.
- Portfolio turnover.

### AI-specific performance

- Return difference versus matched quantitative control.
- Risk-adjusted return difference.
- AI intervention success rate.
- Performance of rejected recommendations.
- Performance of AI alternatives.
- Value added through position sizing.
- Value added through exit decisions.
- AI research cost.
- Cost per investment decision.
- Cost per intervention.
- Net economic value added.

### Economic evaluation

For each matched pair, calculate:

AI gross value added = AI portfolio return minus quantitative portfolio return, expressed in monetary terms.

AI net value added = AI gross value added minus attributable incremental AI and research costs.

Trading costs should already be reflected in portfolio returns and must not be deducted twice.

Report shared infrastructure costs separately.

Document how shared AI research costs are allocated between portfolios.

Do not confuse higher returns achieved through higher risk with improved investment intelligence.

## 21. Experimental methodology

The initial experiment will run for six months.

### Primary comparison

Each AI-enhanced portfolio is compared with its matched quantitative control.

### Secondary comparisons

- Quantitative portfolios versus passive benchmarks.
- AI portfolios versus passive benchmarks.
- Adaptive AI versus frozen AI.
- Different AI models operating the same investment philosophy.
- Revised quantitative strategies versus original quantitative strategies.

### Experimental controls

- Identical initial capital.
- Identical start dates.
- Identical investment opportunities.
- Comparable information access.
- Identical execution assumptions.
- Identical risk constraints.
- Fixed original strategy configurations.
- Versioned experimental changes.
- Immutable decision records.
- Consistent performance measurement.

### Research hypotheses

H1: Active quantitative investment produces different risk-adjusted returns from passive investment.

H2: AI-enhanced investment improves risk-adjusted returns relative to matched quantitative controls.

H3: AI's incremental investment returns exceed its incremental operating costs.

H4: AI adds more value in some investment philosophies than others.

H5: AI adds more value to certain types of investment decisions than others.

H6: Adaptive AI improves performance relative to frozen AI strategies.

H7: More capable AI models produce better investment decisions.

H8: Qualitative reasoning over unstructured information provides additional value beyond reasoning over structured financial data alone.

### Statistical limitations

Six months is an initial feasibility experiment, not proof of a durable investment advantage.

Account for:

- Small sample sizes.
- Market regime effects.
- Survivorship bias.
- Look-ahead bias.
- Selection bias.
- Overfitting.
- Multiple strategy comparisons.
- Random variation.
- Correlated portfolio returns.
- Factor and sector exposure.

Do not treat individual daily returns or overlapping investments as fully independent observations.

Report uncertainty and sample sizes.

Where sufficient data exists, use appropriate paired statistical comparisons and time-series-aware uncertainty estimates.

Avoid claiming statistical significance where the available evidence is insufficient.

## 22. Historical backtesting

Support historical testing where reliable data permits.

Ideally investigate 10–20 years of historical market conditions.

Requirements:

- Point-in-time fundamentals.
- Historical index membership.
- Delisted securities.
- Corporate actions.
- Dividend-adjusted returns.
- Realistic execution assumptions.
- Historical exchange rates.
- Walk-forward evaluation.
- Separate development and evaluation periods.

### AI-specific historical limitations

A contemporary language model may already know what happened to a company after a historical decision date.

Restricting its supplied documents to historical information does not eliminate knowledge contained in its training data.

Therefore:

- Treat historical AI backtests as exploratory.
- Explicitly disclose potential model knowledge leakage.
- Do not use historical AI performance as primary evidence of predictive ability.
- Prioritise prospective live paper trading for evaluating AI.

Quantitative strategies can be evaluated historically more reliably, provided appropriate point-in-time data exists.

## 23. AI model comparison

Support multiple AI providers and model configurations.

Allow independent configuration of:

- Research model.
- Portfolio decision model.
- Evaluation model.
- Model version.
- Research depth.
- Token limits.
- Cost limits.
- Temperature where supported.

Potential configurations:

- Frontier Claude model.
- Frontier OpenAI model.
- Lower-cost cloud model.
- Local Ollama model.
- Hybrid model architecture.

The same investment philosophy must be capable of running across different models.

When comparing models, retain the same:

- Quantitative control.
- Strategy instructions.
- Financial data.
- Research materials.
- Portfolio constraints.
- Decision opportunities.

Record model version changes.

Do not silently replace a model during an experiment.

Where provider-side model changes cannot be prevented, record the limitation.

Local models should be accessed through a secure local worker rather than an unauthenticated public Ollama endpoint.

## 24. Cost management

Keep operating costs low.

Implement:

- Financial data caching.
- Shared company research where appropriate.
- Incremental data updates.
- Model response caching.
- Batch processing.
- Deterministic pre-screening.
- Configurable token limits.
- Daily and monthly spending limits.
- Model usage logging.

Initial operating target:

- Existing free hosting and database allowances where feasible.
- Approximately £20–£50 per month in AI expenditure.

This is a provisional budget, not a guaranteed operating cost.

If the budget is reached:

- Pause discretionary AI research.
- Continue basic portfolio valuation.
- Record missed AI decision opportunities.
- Flag affected experimental comparisons.

Do not allow budget exhaustion to silently invalidate matched comparisons.

## 25. Database architecture

Design a relational schema covering:

### Financial data

- Companies.
- Securities.
- Exchanges.
- Investment universes.
- Historical universe membership.
- Market prices.
- Financial statements.
- Financial metrics.
- Corporate actions.
- Dividends.
- Exchange rates.
- Source documents.
- Company research.
- Valuation estimates.

### Experimental data

- Experiments.
- Experimental configurations.
- Matched portfolio pairs.
- Investment philosophies.
- Strategy versions.
- Quantitative rule configurations.
- AI prompt configurations.
- Model configurations.
- Experimental branches.
- Benchmark definitions.

### Portfolio data

- Portfolios.
- Portfolio holdings.
- Portfolio snapshots.
- Investment decisions.
- Quantitative recommendations.
- AI recommendations.
- AI interventions.
- Counterfactual decisions.
- Simulated orders.
- Transactions.
- Cash ledger.
- Investment theses.

### Evaluation data

- Portfolio evaluations.
- Matched-pair evaluations.
- Intervention outcomes.
- Performance metrics.
- Risk metrics.
- Strategy evaluation reports.
- Model usage.
- Operating costs.

### Operational data

- Scheduled jobs.
- Data ingestion events.
- System events.
- Error logs.
- Notifications.

Use stable security identifiers rather than relying exclusively on ticker symbols.

Store financial amounts with appropriate precision.

Maintain original transaction currencies alongside GBP-converted values.

Historical decisions, transactions and research records must be immutable.

Implement database migrations and automated backups.

## 26. Security and reliability

- Keep credentials server-side.
- Require authentication.
- Validate AI-generated structured outputs.
- Reject invalid trade instructions.
- Enforce portfolio constraints deterministically.
- Prevent duplicate trade execution.
- Implement rate limiting.
- Detect stale or missing market data.
- Prevent trading based on invalid prices.
- Implement automated retries.
- Log failures.
- Protect against prompt injection.
- Restrict AI agents to authorised application functions.
- Prevent AI agents from modifying application source code or credentials.

Agents may propose strategy changes but must not autonomously remove risk controls or modify the execution engine.

No real brokerage credentials or real-money trading capabilities should exist in the initial application.

## 27. Notifications and reporting

Provide optional notifications for:

- New investments.
- Position sales.
- Significant portfolio movements.
- Investment thesis invalidation.
- Significant AI deviations.
- New strategy variants.
- Material company announcements.
- Data provider failures.
- AI budget thresholds.
- Monthly performance reports.

### Weekly report

Summarise:

- Portfolio performance.
- Quantitative recommendations.
- AI decisions.
- Material differences between matched portfolios.
- New positions.
- Sold positions.
- Investment rationales.
- Significant market developments.

### Monthly research report

Summarise:

- Passive benchmark performance.
- Quantitative strategy performance.
- AI strategy performance.
- Adaptive strategy performance.
- Matched-pair comparisons.
- AI intervention outcomes.
- Risk-adjusted performance.
- AI operating costs.
- Emerging patterns.
- Experimental limitations.
- Proposed strategy improvements.

The report should explicitly answer:

What evidence do we currently have that AI is adding investment value, and how confident should we be in that evidence?

Reports should be accessible within the application and exportable as Markdown or CSV where appropriate.

## 28. Implementation roadmap

### Phase 1 — Financial foundation

- Inspect existing repository.
- Establish application architecture.
- Create database schema.
- Investigate data providers.
- Implement market data ingestion.
- Implement financial metric calculations.
- Build market explorer.
- Establish data quality monitoring.

### Phase 2 — Quantitative investment engine

- Implement Buffett Quant.
- Define and freeze its initial investment rules.
- Implement ranking and screening.
- Implement deterministic portfolio construction.
- Implement buy and sell recommendations.
- Test reproducibility.

### Phase 3 — Paper trading and benchmarks

- Implement simulated portfolios.
- Implement transaction and cash ledgers.
- Implement simulated execution.
- Account for fees, currency and dividends.
- Create passive benchmark portfolios.
- Build performance charts.

### Phase 4 — First matched AI experiment

- Implement Buffett AI.
- Provide it with Buffett Quant recommendations.
- Enable AI acceptance and override decisions.
- Implement investment memory.
- Record AI interventions.
- Build matched-pair comparison.
- Establish counterfactual decision tracking.
- Implement scheduled execution.

At the end of this phase, the application should support a complete controlled experiment involving:

1. Passive benchmark.
2. Buffett Quant.
3. Buffett AI.

This is the minimum viable experimental architecture.

### Phase 5 — Multi-strategy laboratory

- Implement Graham Quant and Graham AI.
- Implement Growth Quant and Growth AI.
- Implement Contrarian Quant and Contrarian AI.
- Implement Momentum Quant and Momentum AI.
- Build comparative leaderboard.
- Build AI value attribution dashboard.
- Introduce comprehensive cost controls.

### Phase 6 — Adaptive intelligence

- Implement frozen and adaptive AI counterparts.
- Implement evaluation agent.
- Introduce strategy versioning.
- Implement experimental branching.
- Preserve matched quantitative controls.
- Build strategy laboratory.
- Establish monthly evaluation reports.

### Phase 7 — Backtesting and validation

- Investigate reliable historical data.
- Implement point-in-time quantitative backtesting.
- Validate financial calculations.
- Test execution realism.
- Test counterfactual evaluation.
- Conduct walk-forward experiments.
- Document historical AI limitations.

### Phase 8 — Six-month experiment

- Freeze original strategy configurations.
- Confirm benchmarks.
- Confirm initial capital.
- Confirm portfolio constraints.
- Confirm AI models.
- Confirm operating budgets.
- Record research hypotheses.
- Activate scheduled execution.
- Begin collecting prospective experimental evidence.

## 29. MVP acceptance criteria

The MVP is complete when:

- Real financial market data can be retrieved and stored.
- Financial metrics can be calculated deterministically.
- A credible quantitative investment strategy can operate autonomously.
- A matched AI-enhanced strategy can operate autonomously.
- Both portfolios receive the same quantitative recommendations.
- The AI can accept or override those recommendations.
- AI deviations are recorded.
- Both portfolios use the same simulated execution engine.
- Both portfolios can buy, hold and sell simulated shares.
- Cash, fees, dividends and currency are correctly accounted for.
- A passive benchmark operates alongside both portfolios.
- Matched-pair performance can be compared visually.
- Every investment decision has an immutable record.
- Scheduled jobs run without manual intervention.
- Portfolio constraints cannot be breached through AI instructions.
- AI costs are monitored and capped.
- Transactions and quantitative decisions are reproducible.
- No real-money trading capability exists.

### Required validation tests

Demonstrate that:

- Identical quantitative inputs produce identical decisions.
- Quantitative controls make no LLM calls.
- Matched portfolios receive equivalent market snapshots.
- The execution engine treats equivalent orders identically.
- AI overrides are distinguishable from quantitative recommendations.
- Future information cannot enter historical decision inputs.
- Invalid orders are rejected.
- Duplicate orders cannot execute twice.
- Dividend payments reconcile correctly.
- Currency conversions reconcile correctly.
- Portfolio valuations reconcile with the transaction ledger.
- Strategy changes cannot overwrite historical configurations.
- Experimental branches preserve their starting state.

## 30. Instructions for Claude

Before implementing the application:

1. Inspect the existing tomwm-lab repository.
2. Identify reusable components, database patterns and deployment conventions.
3. Assess financial data provider feasibility, coverage, licensing and costs.
4. Identify infrastructure requirements beyond Vercel and Turso.
5. Produce a technical implementation plan.
6. Produce the proposed database schema.
7. Define the matched-pair experimental architecture.
8. Define the initial Buffett Quant investment methodology.
9. Identify decisions requiring my input.
10. Identify expected operating costs.
11. Identify major technical and experimental risks.
12. Recommend simplifications that preserve experimental integrity.

Maintain a persistent project specification, architecture record and implementation checklist in the repository.

Do not attempt to build every feature simultaneously.

Prioritise the first functioning controlled experiment:

**Shared market data → Quantitative screening → Deterministic investment recommendation → Quantitative portfolio decision and AI-enhanced portfolio decision → Shared simulated execution → Matched performance comparison.**

Once this loop works reliably, expand the application incrementally.

Do not prioritise sophisticated AI capabilities ahead of reliable financial data, credible quantitative controls and realistic trade execution.

The ultimate objective is not to demonstrate that AI can autonomously trade stocks.

It is to establish whether intelligence itself adds measurable investment value beyond conventional financial analysis, and whether that value can be systematically improved over time.
