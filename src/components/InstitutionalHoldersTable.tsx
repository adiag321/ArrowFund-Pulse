"use client";

import { useMemo, useState } from "react";
import type { InstitutionalHolderPerson } from "@/types/companyDetail";
import { formatCompactUsd } from "@/lib/pricing";
import { getLinkedinUrl, linkedinSearchUrl } from "@/lib/linkedinProfiles";

export function InstitutionalHoldersTable({ data }: { data: InstitutionalHolderPerson[] }) {
  const [firm, setFirm] = useState<"all" | string>("all");

  const firmCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of data) counts.set(d.firm, (counts.get(d.firm) ?? 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [data]);

  const topFirm = firmCounts[0];

  const sorted = useMemo(
    () => [...data].sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity)),
    [data]
  );
  const filtered = useMemo(() => (firm === "all" ? sorted : sorted.filter((d) => d.firm === firm)), [sorted, firm]);

  return (
    <div>
      <div className="mb-4 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        <span className="font-semibold text-foreground">{firmCounts.length}</span> firms ·{" "}
        <span className="font-semibold text-foreground">{data.length}</span> portfolio managers
        {topFirm && (
          <>
            {" "}
            · <span className="font-semibold text-foreground">{topFirm[0]}</span> holds the most ({topFirm[1]})
          </>
        )}
      </div>

      <p className="mb-4 text-xs text-zinc-500 dark:text-zinc-400">
        Influence Score is computed from the position size this person&apos;s fund(s) hold, their tenure as PM, recent
        deal activity, and known relationship data — a quick read on who to engage with first at each firm.
      </p>

      <div className="mb-4 flex flex-wrap gap-1">
        <button
          onClick={() => setFirm("all")}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            firm === "all"
              ? "border-foreground bg-foreground text-background"
              : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
          }`}
        >
          All ({data.length})
        </button>
        {firmCounts.map(([f, count]) => (
          <button
            key={f}
            onClick={() => setFirm(f)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              firm === f
                ? "border-foreground bg-foreground text-background"
                : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
            }`}
          >
            {f} ({count})
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full min-w-[800px] text-left text-sm">
          <thead>
            <tr className="whitespace-nowrap bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
              <th className="px-5 py-3 font-medium">Name</th>
              <th className="px-5 py-3 font-medium">Firm</th>
              <th className="px-5 py-3 font-medium">Role</th>
              <th className="px-5 py-3 font-medium">Position Size</th>
              <th className="px-5 py-3 font-medium">Influence Score</th>
              <th className="px-5 py-3 font-medium">Contact Info</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((d, i) => (
              <tr key={`${d.name}-${d.firm}-${i}`} className={i > 0 ? "border-t border-dashed border-zinc-200 dark:border-zinc-800" : ""}>
                <td className="whitespace-nowrap px-5 py-3 font-medium text-foreground">
                  {d.name}
                  {d.rankInCompany === 1 && (
                    <span className="ml-2 whitespace-nowrap rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-accent">
                      Top ranked
                    </span>
                  )}
                </td>
                <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{d.firm}</td>
                <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{d.role}</td>
                <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">
                  {d.positionUsd !== undefined ? formatCompactUsd(d.positionUsd) : "—"}
                </td>
                <td className="px-5 py-3">
                  {d.score !== undefined ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="font-semibold text-foreground">{d.score.toFixed(0)}</span>
                      {d.rankInCompany !== undefined && (
                        <span className="text-xs text-zinc-400 dark:text-zinc-500">#{d.rankInCompany}</span>
                      )}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="whitespace-nowrap px-5 py-3">
                  {(() => {
                    const url = getLinkedinUrl(d.name, d.firm);
                    return url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-accent hover:underline"
                      >
                        LinkedIn
                      </a>
                    ) : (
                      <a
                        href={linkedinSearchUrl(d.name, d.firm)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="No verified profile yet: opens a LinkedIn people search"
                        className="text-xs text-zinc-400 hover:text-foreground hover:underline dark:text-zinc-500"
                      >
                        Search LinkedIn
                      </a>
                    );
                  })()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <p className="px-5 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">No matches.</p>
        )}
      </div>
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
        Showing {filtered.length} of {data.length} entries, sorted by influence score (position size, tenure, deal
        activity).
      </p>
    </div>
  );
}
