export type FundingRound = {
  label: string;
  date: string; // ISO date
  valuationUsd: number; // post-money valuation at this round
  amountRaisedUsd?: number; // undisclosed for some rounds (e.g. tender offers) — omit rather than guess
  source?: "auto-detected"; // set by src/lib/valuationSignals.ts; absent means hand-researched
  sourceUrl?: string; // the article the auto-detected round was extracted from
};

export type RevenuePoint = {
  amountUsd: number;
  asOf: string; // ISO date
  note: string;
  source?: "auto-detected";
  sourceUrl?: string;
};

export type CompanyDetail = {
  id: string;
  consensusValuationUsd: number; // current secondary-market consensus (same as Company.valuationUsd)
  consensusAsOf: string; // ISO date this consensus valuation was captured
  lastRoundValuationUsd: number;
  lastRoundLabel: string;
  lastRoundDate: string; // ISO date
  totalFundingUsd: number;
  totalFundingNote: string;
  fundingRounds: FundingRound[]; // chronological, real primary rounds only
  revenue: RevenuePoint[]; // only publicly disclosed figures; empty if none disclosed
  aboutParagraphs: string[];
};
