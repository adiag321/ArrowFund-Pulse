import type { ClarityPricePoint } from "@/types/clarity";
import type { Company } from "@/types/company";
import snapshot from "../../data/stock-prices.json";

// Daily closing prices of the companies that are now listed, from Yahoo Finance (no key needed), refreshed hourly.
// data/stock-prices.json is a saved copy (npm run update:stocks), used whenever Yahoo doesn't answer.
export type StockHistory = ClarityPricePoint[]; // chronological; the last point is the latest price

type Listing = NonNullable<Company["publicListing"]>;
type Chart = {
  chart: { result?: { meta: { currency: string }; timestamp?: number[]; indicators: { quote: { close?: (number | null)[] }[] } }[] | null };
};

export async function fetchStockHistory({ ticker, since }: Pick<Listing, "ticker" | "since">): Promise<StockHistory> {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=5y&interval=1d`, {
    next: { revalidate: 3600 },
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Yahoo ${ticker}: HTTP ${res.status}`);
  const result = ((await res.json()) as Chart).chart.result?.[0];
  if (!result || result.meta.currency !== "USD") throw new Error(`Yahoo ${ticker}: no USD prices`);
  const closes = result.indicators.quote[0]?.close ?? [];
  const history = (result.timestamp ?? []).flatMap((t, i) => {
    const date = new Date(t * 1000).toISOString().slice(0, 10);
    const close = closes[i];
    // Before `since` the ticker was the SPAC's (or, for TAE, Trump Media alone), not this company.
    return typeof close === "number" && date >= since ? [{ date, price: Math.round(close * 100) / 100 }] : [];
  });
  if (history.length === 0) throw new Error(`Yahoo ${ticker}: empty`);
  return history;
}

export async function getStockHistory(listing: Listing): Promise<StockHistory> {
  try {
    return await fetchStockHistory(listing);
  } catch (err) {
    console.warn("[stockPrices]", err instanceof Error ? err.message : err);
    return (snapshot as Record<string, StockHistory>)[listing.ticker] ?? [];
  }
}
