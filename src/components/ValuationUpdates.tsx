import { formatCompactUsd, formatDate } from "@/lib/pricing";
import type { ValuationAuditEntry } from "@/lib/valuationSignals";
import type { RevenueAuditEntry } from "@/lib/revenueSignals";

type DisplayEntry = { key: string; sortKey: string; label: string; amountUsd: number; date: string; sourceUrl: string; sourceName: string };

function fromValuation(entries: ValuationAuditEntry[]): DisplayEntry[] {
  return entries.map((e, i) => ({
    key: `v-${i}-${e.sourceUrl}`,
    sortKey: e.appliedAt,
    label: e.kind === "funding-round" ? `${e.roundLabel ?? "New round"} detected` : "Valuation updated",
    amountUsd: e.valuationUsd,
    date: e.date,
    sourceUrl: e.sourceUrl,
    sourceName: e.sourceName,
  }));
}

function fromRevenue(entries: RevenueAuditEntry[]): DisplayEntry[] {
  return entries.map((e, i) => ({
    key: `r-${i}-${e.sourceUrl}`,
    sortKey: e.appliedAt,
    label: e.note.includes("ARR") ? "ARR updated" : "Revenue updated",
    amountUsd: e.amountUsd,
    date: e.date,
    sourceUrl: e.sourceUrl,
    sourceName: e.sourceName,
  }));
}

// Makes the auto-update pipeline (src/lib/valuationSignals.ts, revenueSignals.ts) visible and
// checkable instead of a silent black box — every entry here links back to the exact article
// that triggered it.
export function ValuationUpdates({
  valuationEntries,
  revenueEntries,
}: {
  valuationEntries: ValuationAuditEntry[];
  revenueEntries: RevenueAuditEntry[];
}) {
  const entries = [...fromValuation(valuationEntries), ...fromRevenue(revenueEntries)]
    .sort((a, b) => b.sortKey.localeCompare(a.sortKey))
    .slice(0, 5);

  if (entries.length === 0) return null;

  return (
    <div className="mt-4 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <h3 className="font-heading text-xs font-bold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Auto-detected updates
      </h3>
      <ul className="mt-2 space-y-2">
        {entries.map((entry) => (
          <li key={entry.key} className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
            <span className="font-medium text-foreground">{entry.label}</span> → {formatCompactUsd(entry.amountUsd)} on{" "}
            {formatDate(entry.date)} — source:{" "}
            <a href={entry.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              {entry.sourceName}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
