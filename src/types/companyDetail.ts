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

export type SpvFiling = {
  name: string; // SPV/sponsor name; administrative "a Series of X LLC" tail stripped; repeat-sponsor
  // filings (e.g. Hiive's Series I-VII) share the same name so they aggregate into one bar
  investors: number; // investor count for this single SEC Form D filing
  filingYear: number; // calendar year of the filing_date
};

export type SpvRelatedPerson = {
  spvName: string; // same grouped/cleaned sponsor name as SpvFiling.name, for consistency with the chart above
  personOrEntity: string;
  relationship: string;
  kind: "related" | "signer" | "issuer" | "sales_comp";
  city: string | null;
  state: string | null;
};

export type InstitutionalHolderPerson = {
  name: string;
  firm: string; // the fund adviser/manager this person works for
  role: string;
  group: "decision-maker" | "holder-controller" | "broker";
  score?: number; // from the "Person scores" sheet: composite of position size, tenure, deal activity, Attio presence
  rankInCompany?: number; // this person's rank (1 = highest score) among all scored people for this company
  positionUsd?: number; // dollar value of the fund position(s) this person manages that hold this company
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
  spvFilings?: SpvFiling[]; // SEC Form D filings (N-PORT holders workbook) with >0 investors; only populated where sourced
  spvRelatedPersons?: SpvRelatedPerson[]; // people/entities named on those same Form D filings (signers, managers, promoters)
  institutionalHolderPeople?: InstitutionalHolderPerson[]; // PMs/decision-makers at N-PORT funds holding this company
};
