import type { ClarityCompany, PriceSource } from "@/types/clarity";
import type { MarketPrice } from "@/types/dealDesk";
import otherPrices from "../../data/market-prices.json";
import checks from "../../data/price-checks.json";

// The market price the Deal Desk compares blocks with: the middle of every source that agrees, not one source alone.
// data/market-prices.json comes from `npm run update:prices`; our own price sheet and the researched companies give the rest.
// data/price-checks.json holds prices looked up by hand where those sources were missing or disagreed.
const others = otherPrices as Record<string, PriceSource[]>;
const checked = checks.prices as Record<string, (Omit<PriceSource, "url"> & { url: string | null })[]>;
const DAY = 86_400_000;
const MAX_DAYS = 90; // an older price says little about today
const MAX_ROUND_DAYS = 180; // the last round's own price counts for longer: it is what investors really paid
const MAX_GAP = 1.4; // further apart than this, two sources are not pricing the same thing (stock split, share class)
export const OUR_SHEET = "Our price sheet";

const middle = (sorted: number[]) => (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2);

export function marketPriceOf(id: string, company: ClarityCompany | undefined, now: number): MarketPrice | null {
  const all: (Omit<PriceSource, "url"> & { url: string | null })[] = [];
  if (company?.priceSources) all.push(...company.priceSources);
  else if (company?.latestPpsUsd != null && company.ppsAsOf) all.push({ name: OUR_SHEET, price: company.latestPpsUsd, date: company.ppsAsOf, url: null });
  // The same site read at two moments counts once, at its newest.
  for (const o of [...(others[id] ?? []), ...(checked[id] ?? [])]) {
    const same = all.findIndex((s) => s.name === o.name);
    if (same < 0) all.push(o);
    else if (o.date > all[same].date) all[same] = o;
  }
  let recent = all.filter((s) => now - Date.parse(s.date) <= MAX_DAYS * DAY);
  // No trading price anywhere: the last round's own share price, if it is recent.
  if (!recent.length && company?.lastRoundPpsUsd != null && company.lastRoundDate && now - Date.parse(company.lastRoundDate) <= MAX_ROUND_DAYS * DAY)
    recent = [{ name: "Last round", price: company.lastRoundPpsUsd, date: company.lastRoundDate, url: null }];
  if (!recent.length) return null;

  const prices = recent.map((s) => s.price).sort((a, b) => a - b);
  const fits = (price: number, to: number) => Math.max(price, to) <= MAX_GAP * Math.min(price, to);
  // Two sources far apart have no middle: keep the first, which is the one the company page shows.
  const centre = recent.length === 2 && !fits(prices[0], prices[1]) ? recent[0].price : middle(prices);
  const near = recent.filter((s) => fits(s.price, centre));
  const used = near.length ? near : [recent[0]];
  return {
    price: middle(used.map((s) => s.price).sort((a, b) => a - b)),
    sources: recent.map((s) => ({ ...s, used: used.includes(s) })),
    unsure: used.length * 2 <= recent.length, // no majority agrees
  };
}
