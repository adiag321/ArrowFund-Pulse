import type { ClarityCompany, ClarityData } from "@/types/clarity";
import clarityData from "../../data/clarity.json";

// data/clarity.json is generated from the Clarity Excel export by scripts/import-clarity.ts
// (npm run import:clarity). It is static: a new export means re-running the import and
// deploying. Companies not in it keep the older Yahoo-based figures.
const data = clarityData as ClarityData;

export const CLARITY_AS_OF = data.asOf;

// The newest price date of any company; moves by itself with each import.
export const LATEST_PRICE_DATE = Object.values(data.companies).reduce(
  (latest, c) => (c.ppsAsOf && c.ppsAsOf > latest ? c.ppsAsOf : latest),
  data.asOf ?? ""
);

export function getClarityCompany(id: string): ClarityCompany | undefined {
  return data.companies[id];
}

// Clarity prices run from ~$1 to ~$1,000, so always show cents.
export function formatPps(price: number): string {
  return `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatPct(fraction: number): string {
  const pct = fraction * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(pct !== 0 && Math.abs(pct) < 10 ? 1 : 0)}%`;
}
