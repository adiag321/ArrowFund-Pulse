export type Company = {
  id: string; // slug, e.g. "openai"
  name: string;
  valuation: string; // display string, e.g. "$1.183T"
  valuationUsd: number; // numeric, for sorting
  sector: string; // drives the Industry filter
  region: string; // HQ country
  description: string;
};
