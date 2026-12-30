import type { FundingRound } from "@/types/companyDetail";

// Flat assumption applied to every company so the math stays simple and transparent.
// This does NOT resemble a real outstanding share count — see disclaimer copy wherever it's shown.
export const SHARES_OUTSTANDING = 1_000_000_000;

export type PricePoint = {
  date: number;
  price: number;
  label: string;
  isConsensus: boolean;
  source?: "auto-detected";
};

export function priceFromValuation(valuationUsd: number): number {
  return valuationUsd / SHARES_OUTSTANDING;
}

// Pass null for the consensus to plot funding rounds only (needs at least one round).
export function buildPricePoints(
  fundingRounds: FundingRound[],
  consensusValuationUsd: number | null,
  consensusAsOf: string
): PricePoint[] {
  const roundPoints: PricePoint[] = fundingRounds.map((r) => ({
    date: new Date(r.date).getTime(),
    price: priceFromValuation(r.valuationUsd),
    label: r.label,
    isConsensus: false,
    source: r.source,
  }));
  if (consensusValuationUsd === null) return roundPoints.sort((a, b) => a.date - b.date);
  const consensusPoint: PricePoint = {
    date: new Date(consensusAsOf).getTime(),
    price: priceFromValuation(consensusValuationUsd),
    label: "Consensus estimate",
    isConsensus: true,
  };
  return [...roundPoints, consensusPoint].sort((a, b) => a.date - b.date);
}

// Straight-line interpolation between the two real points bounding `date`; flat before the
// first point and after the last.
export function valueAt(points: PricePoint[], date: number): number {
  if (date <= points[0].date) return points[0].price;
  if (date >= points[points.length - 1].date) return points[points.length - 1].price;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (date >= a.date && date <= b.date) {
      const t = (date - a.date) / (b.date - a.date);
      return a.price + t * (b.price - a.price);
    }
  }
  return points[points.length - 1].price;
}

export function computeOneYearChange(points: PricePoint[]): { currentPrice: number; pct: number } {
  const today = points[points.length - 1].date;
  const oneYearAgo = today - 365 * 24 * 60 * 60 * 1000;
  const priceOneYearAgo = valueAt(points, oneYearAgo);
  const currentPrice = points[points.length - 1].price;
  return { currentPrice, pct: ((currentPrice - priceOneYearAgo) / priceOneYearAgo) * 100 };
}

export type YearlyValuationPoint = {
  year: number;
  valuationUsd: number;
  isCurrent: boolean;
  source?: "auto-detected";
};

// One row per calendar year (UTC) — the latest known point within that year, so a year with
// both a funding round and (for the current year) the consensus estimate shows the consensus.
export function buildYearlyValuationPoints(
  fundingRounds: FundingRound[],
  consensusValuationUsd: number,
  consensusAsOf: string
): YearlyValuationPoint[] {
  const points = [
    ...fundingRounds.map((r) => ({ date: new Date(r.date).getTime(), valuationUsd: r.valuationUsd, source: r.source })),
    { date: new Date(consensusAsOf).getTime(), valuationUsd: consensusValuationUsd, source: undefined },
  ].sort((a, b) => a.date - b.date);

  const byYear = new Map<number, { valuationUsd: number; source?: "auto-detected" }>();
  for (const p of points) {
    byYear.set(new Date(p.date).getUTCFullYear(), { valuationUsd: p.valuationUsd, source: p.source });
  }

  const years = Array.from(byYear.keys()).sort((a, b) => a - b);
  const latestYear = years[years.length - 1];
  return years.map((year) => {
    const v = byYear.get(year)!;
    return { year, valuationUsd: v.valuationUsd, isCurrent: year === latestYear, source: v.source };
  });
}

export function formatPrice(price: number): string {
  return `$${price.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

export function formatCompactUsd(amountUsd: number): string {
  const abs = Math.abs(amountUsd);
  if (abs >= 1_000_000_000_000) return `$${(amountUsd / 1_000_000_000_000).toFixed(amountUsd % 1_000_000_000_000 === 0 ? 0 : 1)}T`;
  if (abs >= 1_000_000_000) return `$${(amountUsd / 1_000_000_000).toFixed(amountUsd % 1_000_000_000 === 0 ? 0 : 1)}B`;
  if (abs >= 1_000_000) return `$${(amountUsd / 1_000_000).toFixed(amountUsd % 1_000_000 === 0 ? 0 : 1)}M`;
  return `$${amountUsd.toLocaleString("en-US")}`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
