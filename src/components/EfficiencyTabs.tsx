"use client";

import { useState } from "react";
import type { FundingRound, RevenuePoint } from "@/types/companyDetail";
import type { ClarityFundingRound } from "@/types/clarity";
import { buildYearlyValuationPoints, formatCompactUsd } from "@/lib/pricing";
import { formatPps } from "@/lib/clarity";

type Row = { year: number; value: number; isCurrent: boolean; tag?: string };

function YoYBadge({ pct, comparable }: { pct: number | null; comparable: boolean }) {
  if (pct === null) return <span className="text-zinc-400 dark:text-zinc-600">—</span>;
  if (!comparable) {
    return (
      <span
        title="Not directly comparable — the prior year uses a different methodology."
        className="inline-block cursor-help rounded-full border border-zinc-300 bg-zinc-50 px-2.5 py-0.5 text-xs font-semibold text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
      >
        {pct >= 0 ? "+" : ""}
        {pct.toFixed(0)}%*
      </span>
    );
  }
  const positive = pct >= 0;
  return (
    <span
      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        positive
          ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
          : "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400"
      }`}
    >
      {positive ? "+" : ""}
      {pct.toFixed(0)}%
    </span>
  );
}

function MethodologyTag({ tag }: { tag: string }) {
  return (
    <span className="ml-2 rounded-full border border-zinc-300 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
      {tag}
    </span>
  );
}

function CurrentBadge() {
  return (
    <span className="ml-2 rounded-full border border-zinc-300 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
      Current
    </span>
  );
}

function InfoIcon({ title }: { title: string }) {
  return (
    <span title={title} className="inline-flex cursor-help text-zinc-400 dark:text-zinc-600">
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.3">
        <circle cx="8" cy="8" r="6.3" />
        <path d="M8 7.2v4" strokeLinecap="round" />
        <circle cx="8" cy="5.1" r="0.6" fill="currentColor" stroke="none" />
      </svg>
    </span>
  );
}

function MetricTable({
  columnLabel,
  columnInfo,
  rows,
  format,
}: {
  columnLabel: string;
  columnInfo: string;
  rows: Row[];
  format: (value: number) => string;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
      <table className="w-full min-w-[420px] text-left text-sm">
        <thead>
          <tr className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
            <th className="px-5 py-3 font-medium">Year</th>
            <th className="px-5 py-3 font-medium">
              <span className="inline-flex items-center gap-1.5">
                {columnLabel}
                <InfoIcon title={columnInfo} />
              </span>
            </th>
            <th className="px-5 py-3 font-medium">Dynamic (YoY)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const prevRow = i > 0 ? rows[i - 1] : null;
            const pct = prevRow ? ((row.value - prevRow.value) / prevRow.value) * 100 : null;
            const comparable = !prevRow?.tag || !row.tag || prevRow.tag === row.tag;
            return (
              <tr key={row.year} className={i > 0 ? "border-t border-dashed border-zinc-200 dark:border-zinc-800" : ""}>
                <td className="px-5 py-3.5 font-medium text-foreground">
                  {row.year}
                  {row.isCurrent && <CurrentBadge />}
                </td>
                <td className="px-5 py-3.5 font-semibold text-foreground">
                  {format(row.value)}
                  {row.tag && <MethodologyTag tag={row.tag} />}
                </td>
                <td className="px-5 py-3.5">
                  <YoYBadge pct={pct} comparable={comparable} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const DASH = <span className="text-zinc-400 dark:text-zinc-600">-</span>;

function formatRoundDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// All rows and columns of the Excel "Funding Rounds" sheet for this company, as listed by
// Clarity; "-" wherever Clarity doesn't list a value.
function FundingRoundsTable({ rounds }: { rounds: ClarityFundingRound[] }) {
  const columns = [
    { label: "Date", info: undefined },
    { label: "Round type", info: undefined },
    { label: "Amount raised", info: undefined },
    { label: "Valuation", info: "Post-money valuation." },
    { label: "Price per share", info: undefined },
  ];
  return (
    <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
      <table className="w-full min-w-[600px] text-left text-sm">
        <thead>
          <tr className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
            {columns.map((c, i) => (
              <th key={c.label} className={`px-5 py-3 font-medium ${i >= 2 ? "text-right" : ""}`}>
                <span className="inline-flex items-center gap-1.5">
                  {c.label}
                  {c.info && <InfoIcon title={c.info} />}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rounds.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-5 py-6 text-center text-zinc-500 dark:text-zinc-400">
                No funding rounds available for this company.
              </td>
            </tr>
          )}
          {rounds.map((r, i) => (
            <tr key={i} className={i > 0 ? "border-t border-dashed border-zinc-200 dark:border-zinc-800" : ""}>
              <td className="whitespace-nowrap px-5 py-3.5 text-zinc-600 dark:text-zinc-400">
                {r.date ? formatRoundDate(r.date) : DASH}
              </td>
              <td className="px-5 py-3.5 font-medium text-foreground">
                {r.roundType ?? DASH}
                {r.note && <span className="ml-2 text-xs font-normal text-zinc-500 dark:text-zinc-400">{r.note}</span>}
                {r.sourceUrl && (
                  <a href={r.sourceUrl} target="_blank" rel="noreferrer" className="ml-2 text-xs font-normal text-zinc-500 underline hover:text-accent dark:text-zinc-400">
                    Source
                  </a>
                )}
              </td>
              <td className="px-5 py-3.5 text-right font-mono text-foreground">
                {r.amountRaisedUsd !== null ? formatCompactUsd(r.amountRaisedUsd) : DASH}
              </td>
              <td className="px-5 py-3.5 text-right font-mono font-semibold text-foreground">
                {r.valuationUsd !== null ? formatCompactUsd(r.valuationUsd) : DASH}
              </td>
              <td className="px-5 py-3.5 text-right font-mono text-foreground">
                {r.pricePerShareUsd !== null ? formatPps(r.pricePerShareUsd) : DASH}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const TABS = [
  { id: "funding", label: "Funding rounds" },
  { id: "revenue", label: "Revenue" },
  { id: "valuation", label: "Valuation history" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function methodologyTag(note: string | undefined): string {
  const lower = (note ?? "").toLowerCase();
  if (lower.includes("run-rate")) return "Run-rate";
  if (lower.includes("projected")) return "Projected";
  return "Actual";
}

export function EfficiencyTabs({
  revenue,
  fundingRounds,
  consensusValuationUsd,
  consensusAsOf,
  roundsTable,
}: {
  revenue: RevenuePoint[];
  fundingRounds: FundingRound[];
  consensusValuationUsd?: number; // absent for companies that only have export data
  consensusAsOf?: string;
  // Present for companies in the Clarity export: shows the Clarity "Funding rounds" table in
  // place of the older Yahoo-based "Valuation history" tab.
  roundsTable?: ClarityFundingRound[];
}) {
  const availableTabs = TABS.filter((t) => {
    if (t.id === "funding") return roundsTable !== undefined;
    if (t.id === "valuation") return roundsTable === undefined;
    return revenue.length > 0;
  });
  const [tab, setTab] = useState<TabId>(availableTabs[0].id);

  const revenueByYear = new Map<number, RevenuePoint>();
  for (const r of [...revenue].sort((a, b) => new Date(a.asOf).getTime() - new Date(b.asOf).getTime())) {
    revenueByYear.set(new Date(r.asOf).getUTCFullYear(), r);
  }
  const revenueYears = Array.from(revenueByYear.keys()).sort((a, b) => a - b);
  const latestRevenueYear = revenueYears[revenueYears.length - 1];
  const revenueRows: Row[] = revenueYears.map((year) => {
    const r = revenueByYear.get(year)!;
    return {
      year,
      value: r.amountUsd,
      isCurrent: year === latestRevenueYear,
      tag: methodologyTag(r.note),
    };
  });
  const revenueHasMixedMethodology = revenueRows.some((r, i) => i > 0 && r.tag !== revenueRows[i - 1].tag);

  const yearlyValuation =
    roundsTable === undefined && consensusValuationUsd !== undefined && consensusAsOf
      ? buildYearlyValuationPoints(fundingRounds, consensusValuationUsd, consensusAsOf)
      : [];
  const valuationRows: Row[] = yearlyValuation.map((p) => ({
    year: p.year,
    value: p.valuationUsd,
    isCurrent: p.isCurrent,
    tag: p.source === "auto-detected" ? "Auto-detected" : undefined,
  }));

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1">
        {availableTabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.id
                ? "border-foreground bg-foreground text-background"
                : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "funding" && roundsTable && (
        <>
          <FundingRoundsTable rounds={roundsTable} />
          <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
            Tender offers, strategic and venture-debt rows are included; &quot;-&quot; means the value isn&apos;t
            available.
          </p>
        </>
      )}
      {tab === "revenue" && (
        <>
          <MetricTable
            columnLabel="Revenue (EoY)"
            columnInfo="Most recently disclosed revenue figure within each calendar year. The tag next to each value shows whether it's an actual, projected, or annualized run-rate figure."
            rows={revenueRows}
            format={formatCompactUsd}
          />
          {revenueHasMixedMethodology && (
            <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
              * Years tagged differently (Actual / Projected / Run-rate) use different measurement methods — their YoY
              change is not a like-for-like comparison.
            </p>
          )}
        </>
      )}
      {tab === "valuation" && (
        <MetricTable
          columnLabel="Market Valuation (EoY)"
          columnInfo="Most recent publicly reported valuation within each calendar year (funding rounds and today's consensus estimate)."
          rows={valuationRows}
          format={formatCompactUsd}
        />
      )}
    </div>
  );
}
