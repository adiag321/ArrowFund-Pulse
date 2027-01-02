import type { ClarityCompany, ClarityData } from "@/types/clarity";
import clarityData from "../../data/clarity.json";
import researchedData from "../../data/researched-companies.json";

// data/clarity.json is generated from the Clarity Excel export by scripts/import-clarity.ts
// (npm run import:clarity). It is static: a new export means re-running the import and
// deploying. Companies not in it keep the older Yahoo-based figures.
const data = clarityData as ClarityData;
// Companies the export does not cover: funding rounds and prices researched on the web, each with its source, in the
// same shape so their pages look the same. The export wins once it has them. For a company that is in
// the export, an entry only fills in what the export lacks: a chart (priceHistory), a share count
// (impliedShares) or rounds newer than its last one (fundingRounds).
const researched = researchedData as unknown as Record<string, ClarityCompany>;

export const CLARITY_AS_OF = data.asOf;

// The newest price date of any company; moves by itself with each import.
export const LATEST_PRICE_DATE = Object.values(data.companies).reduce(
  (latest, c) => (c.ppsAsOf && c.ppsAsOf > latest ? c.ppsAsOf : latest),
  data.asOf ?? ""
);

export function getClarityCompany(id: string): ClarityCompany | undefined {
  const exported = data.companies[id];
  if (!exported) return researched[id];
  const extra = researched[id];
  if (!extra) return exported;
  const newer = extra.fundingRounds?.[0];
  return {
    ...exported,
    ...(newer && {
      fundingRounds: [...extra.fundingRounds, ...exported.fundingRounds],
      lastRoundType: newer.roundType,
      lastRoundDate: newer.date,
      lastRoundValuationUsd: newer.valuationUsd,
      lastRoundPpsUsd: newer.pricePerShareUsd,
      lastRoundPpsFrom: null,
    }),
    priceHistory: exported.priceHistory.length > 0 ? exported.priceHistory : (extra.priceHistory ?? []),
    impliedShares: extra.impliedShares,
  };
}

/** True for companies the export does not cover: their figures come from web research. */
export const isResearched = (id: string) => !data.companies[id] && !!researched[id];

// Clarity prices run from ~$1 to ~$1,000, so always show cents.
export function formatPps(price: number): string {
  return `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatPct(fraction: number): string {
  const pct = fraction * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(pct !== 0 && Math.abs(pct) < 10 ? 1 : 0)}%`;
}
