export type Company = {
  id: string; // slug, e.g. "openai"
  name: string;
  valuation: string; // display string, e.g. "$1.183T"
  valuationUsd: number; // numeric, for sorting
  sector: string; // drives the Industry filter
  region: string; // HQ country
  description: string;
  // Set by hand once the company has IPO'd (no ipoPriceUsd for a SPAC merger). pricedOn = IPO pricing date, since = first trading day (ISO dates).
  publicListing?: { exchange: string; ticker: string; ipoPriceUsd?: number; pricedOn: string; since: string };
};
