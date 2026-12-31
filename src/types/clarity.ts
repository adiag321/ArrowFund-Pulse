// Clarity (app.clarity.com) secondary-market data, imported from the
// "Clarity Top 100 – Private Company PPS & Valuation History.xlsx" export by
// scripts/import-clarity.ts into data/clarity.json. Only companies that are also in
// data/companies.json are kept. null always means "Clarity does not list it" — never guessed.

export type ClarityFundingRound = {
  date: string | null; // ISO date
  roundType: string | null;
  amountRaisedUsd: number | null;
  valuationUsd: number | null; // post-money, as listed by Clarity
  pricePerShareUsd: number | null;
  sourceUrl?: string; // researched companies only: the page that states these figures
  priceSourceUrl?: string; // the page that states the price per share, when it is not `sourceUrl`
  note?: string; // "reported" (not confirmed by the company) and/or "approximate" (converted or rounded)
};

export type ClarityPricePoint = {
  date: string; // ISO date: week ending (Friday close); the last point is the latest day
  price: number; // Clarity Price per share, USD
};

export type ClarityCompany = {
  clarityName: string; // company name as it appears in the Excel
  latestPpsUsd: number | null; // "Latest Clarity PPS ($)"
  ppsAsOf: string | null;
  ppsChange3M: number | null; // fractions, e.g. -0.2357 = -23.57%
  ppsChange6M: number | null;
  ppsChange1Y: number | null;
  lastRoundType: string | null;
  lastRoundDate: string | null;
  lastRoundValuationUsd: number | null;
  lastRoundPpsUsd?: number | null; // "Last round PPS ($)"
  lastRoundPpsUnsure?: true; // the sheet warns that its share basis may differ from today's price
  lastRoundPpsFrom?: string | null; // set when that price is from an earlier round, e.g. "Series E (2025-11-18)"
  clarityUrl: string | null;
  priceHistory: ClarityPricePoint[]; // chronological; empty when Clarity has no price chart
  fundingRounds: ClarityFundingRound[]; // in the Excel's order (newest first)
  // Researched companies only: where the price comes from (the first is the one shown) and what other sites say.
  priceSources?: PriceSource[];
  impliedShares?: number; // share count behind that source's price: the valuation it implies ÷ the price
};

export type PriceSource = { name: string; price: number; date: string; url: string };

export type ClarityData = {
  asOf: string | null; // "Data as-of" from the About sheet
  sourceFile: string;
  companies: Record<string, ClarityCompany>; // keyed by our company id
};
