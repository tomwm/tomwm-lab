// Canonical financial concepts and the XBRL tags that can supply them, in
// order of preference. The first tag with a usable value wins; a fallback is
// recorded in the metric's note so data quality stays visible.
//
// Only these tags are ingested from SEC companyfacts.

export type ConceptKind = "duration" | "instant";

export type Concept = {
  kind: ConceptKind;
  unit: "USD" | "shares" | "USD/shares";
  tags: string[];
};

export const CONCEPTS = {
  revenue: {
    kind: "duration",
    unit: "USD",
    tags: [
      "us-gaap:Revenues",
      "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
      "us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax",
      "us-gaap:SalesRevenueNet",
      "us-gaap:SalesRevenueGoodsNet",
    ],
  },
  costOfRevenue: {
    kind: "duration",
    unit: "USD",
    tags: ["us-gaap:CostOfRevenue", "us-gaap:CostOfGoodsAndServicesSold", "us-gaap:CostOfGoodsSold"],
  },
  grossProfit: { kind: "duration", unit: "USD", tags: ["us-gaap:GrossProfit"] },
  operatingIncome: { kind: "duration", unit: "USD", tags: ["us-gaap:OperatingIncomeLoss"] },
  pretaxIncome: {
    kind: "duration",
    unit: "USD",
    tags: [
      "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
      "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
    ],
  },
  incomeTax: { kind: "duration", unit: "USD", tags: ["us-gaap:IncomeTaxExpenseBenefit"] },
  netIncome: { kind: "duration", unit: "USD", tags: ["us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss"] },
  epsDiluted: { kind: "duration", unit: "USD/shares", tags: ["us-gaap:EarningsPerShareDiluted"] },
  interestExpense: {
    kind: "duration",
    unit: "USD",
    tags: [
      "us-gaap:InterestExpense",
      "us-gaap:InterestExpenseNonoperating",
      "us-gaap:InterestExpenseDebt",
      "us-gaap:InterestPaidNet",
    ],
  },
  depreciation: {
    kind: "duration",
    unit: "USD",
    tags: [
      "us-gaap:DepreciationDepletionAndAmortization",
      "us-gaap:DepreciationAndAmortization",
      "us-gaap:DepreciationAmortizationAndAccretionNet",
      "us-gaap:Depreciation",
    ],
  },
  operatingCashFlow: {
    kind: "duration",
    unit: "USD",
    tags: [
      "us-gaap:NetCashProvidedByUsedInOperatingActivities",
      "us-gaap:NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
  },
  capex: {
    kind: "duration",
    unit: "USD",
    tags: [
      "us-gaap:PaymentsToAcquirePropertyPlantAndEquipment",
      "us-gaap:PaymentsToAcquireProductiveAssets",
      "us-gaap:PaymentsToAcquireOtherPropertyPlantAndEquipment",
      "us-gaap:PaymentsForCapitalImprovements",
      "us-gaap:PaymentsToAcquireOilAndGasPropertyAndEquipment",
    ],
  },
  buybacks: { kind: "duration", unit: "USD", tags: ["us-gaap:PaymentsForRepurchaseOfCommonStock"] },
  dividendsPaid: {
    kind: "duration",
    unit: "USD",
    tags: ["us-gaap:PaymentsOfDividends", "us-gaap:PaymentsOfDividendsCommonStock"],
  },
  dilutedShares: {
    kind: "duration",
    unit: "shares",
    tags: ["us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding"],
  },
  totalAssets: { kind: "instant", unit: "USD", tags: ["us-gaap:Assets"] },
  totalLiabilities: { kind: "instant", unit: "USD", tags: ["us-gaap:Liabilities"] },
  currentAssets: { kind: "instant", unit: "USD", tags: ["us-gaap:AssetsCurrent"] },
  currentLiabilities: { kind: "instant", unit: "USD", tags: ["us-gaap:LiabilitiesCurrent"] },
  cash: {
    kind: "instant",
    unit: "USD",
    tags: [
      "us-gaap:CashAndCashEquivalentsAtCarryingValue",
      "us-gaap:CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
      "us-gaap:Cash",
    ],
  },
  shortTermInvestments: {
    kind: "instant",
    unit: "USD",
    tags: [
      "us-gaap:ShortTermInvestments",
      "us-gaap:MarketableSecuritiesCurrent",
      "us-gaap:AvailableForSaleSecuritiesDebtSecuritiesCurrent",
    ],
  },
  equity: {
    kind: "instant",
    unit: "USD",
    tags: ["us-gaap:StockholdersEquity", "us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  },
  // Debt is assembled from parts in metrics.ts because filers tag it many ways.
  longTermDebt: { kind: "instant", unit: "USD", tags: ["us-gaap:LongTermDebt", "us-gaap:LongTermDebtAndCapitalLeaseObligations"] },
  longTermDebtNoncurrent: {
    kind: "instant",
    unit: "USD",
    tags: ["us-gaap:LongTermDebtNoncurrent", "us-gaap:LongTermDebtAndCapitalLeaseObligationsNoncurrent"],
  },
  longTermDebtCurrent: {
    kind: "instant",
    unit: "USD",
    tags: ["us-gaap:LongTermDebtCurrent", "us-gaap:LongTermDebtAndCapitalLeaseObligationsCurrent"],
  },
  shortTermBorrowings: {
    kind: "instant",
    unit: "USD",
    tags: ["us-gaap:ShortTermBorrowings", "us-gaap:CommercialPaper", "us-gaap:DebtCurrent"],
  },
  sharesOutstanding: { kind: "instant", unit: "shares", tags: ["dei:EntityCommonStockSharesOutstanding"] },
} as const satisfies Record<string, Concept>;

export type ConceptName = keyof typeof CONCEPTS;

export const INGESTED_TAGS: Set<string> = new Set(Object.values(CONCEPTS).flatMap((c) => c.tags as readonly string[]));
