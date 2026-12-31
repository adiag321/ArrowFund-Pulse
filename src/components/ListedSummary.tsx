import { StatGrid } from "@/components/StatGrid";
import { formatPct, formatPps } from "@/lib/clarity";
import { formatDate } from "@/lib/pricing";
import type { StockHistory } from "@/lib/stockPrices";
import type { ClarityFundingRound } from "@/types/clarity";
import type { Company } from "@/types/company";

// Two decimals, so a $1.77T IPO doesn't read as $1.8T.
const formatValuation = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n)}`;

// Headline numbers of a company that is now listed: real share price, the round it listed with, and the last private round.
export function ListedSummary({
  company,
  listing,
  history,
  rounds,
}: {
  company: Company;
  listing: NonNullable<Company["publicListing"]>;
  history: StockHistory;
  rounds: ClarityFundingRound[]; // newest first; the first one is the listing itself
}) {
  const latest = history.at(-1);
  const [listingRound, ...privateRounds] = rounds;
  // The last round with a valuation; else the last one at all.
  const lastPrivate = privateRounds.find((r) => r.valuationUsd !== null) ?? privateRounds[0];
  const base = listing.ipoPriceUsd ?? history[0]?.price;
  const change = latest && base ? latest.price / base - 1 : null;

  const caption = (r: ClarityFundingRound | undefined, extra: (string | false | null)[] = []) =>
    r ? [r.roundType, ...extra, r.date && formatDate(r.date), r.valuationUsd === null && "no valuation published"].filter(Boolean).join(" · ") : "Not available";

  return (
    <StatGrid
      stats={[
        {
          icon: <polyline points="1 15 8 8 12 12 23 1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
          label: listing.parent ? "Share Price (parent)" : "Share Price",
          value: latest ? (
            <>
              {formatPps(latest.price)} <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400">/ share</span>
            </>
          ) : (
            "—"
          ),
          badge:
            change !== null ? (
              <span
                className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
                  change >= 0 ? "bg-accent/10 text-accent" : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                }`}
              >
                {change >= 0 ? "▲" : "▼"} {formatPct(Math.abs(change)).replace("+", "")} ·{" "}
                {listing.ipoPriceUsd ? `since the ${formatPps(listing.ipoPriceUsd)} IPO` : "since first day"}
              </span>
            ) : null,
          caption: `${listing.exchange}: ${listing.ticker}${latest ? ` · ${formatDate(latest.date)}` : ""}`,
        },
        {
          icon: (
            <>
              <rect x="2" y="7" width="20" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" fill="none" stroke="currentColor" strokeWidth="2" />
            </>
          ),
          label: listing.ipoPriceUsd ? "IPO Valuation" : "Listing Valuation",
          value: listingRound?.valuationUsd ? formatValuation(listingRound.valuationUsd) : "—",
          caption: caption(listingRound, [listing.ipoPriceUsd ? `${formatPps(listing.ipoPriceUsd)} per share` : null]),
        },
        {
          icon: (
            <>
              <polygon points="12 2 2 7 12 12 22 7 12 2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
              <polyline points="2 17 12 22 22 17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <polyline points="2 12 12 17 22 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </>
          ),
          label: "Last Private Valuation",
          value: lastPrivate?.valuationUsd ? formatValuation(lastPrivate.valuationUsd) : "—",
          caption: caption(lastPrivate),
        },
      ]}
      note={
        <>
          {listing.parent
            ? `The share price is that of ${listing.parent}, which now owns ${company.name}; it covers the whole group, not ${company.name} alone. `
            : "The share price is the real market price (Yahoo Finance), refreshed hourly. "}
          The valuations are from the day of each round, not today&apos;s market value.
        </>
      }
    />
  );
}
