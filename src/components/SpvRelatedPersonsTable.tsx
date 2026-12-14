"use client";

import { useMemo, useState } from "react";
import type { SpvRelatedPerson } from "@/types/companyDetail";
import { SearchInput } from "@/components/SearchInput";
import { getSpvLinkedinUrl, spvLinkedinSearchUrl } from "@/lib/linkedinProfiles";

const KIND_LABELS: Record<SpvRelatedPerson["kind"], string> = {
  related: "Related",
  signer: "Signer",
  issuer: "Issuer",
  sales_comp: "Sales comp.",
};

const PAGE_SIZE = 25;

type GroupedPerson = SpvRelatedPerson & { filingCount: number };

export function SpvRelatedPersonsTable({ data }: { data: SpvRelatedPerson[] }) {
  const [kind, setKind] = useState<"all" | SpvRelatedPerson["kind"]>("all");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Repeat sponsors (Hiive, Augurey, Starbridge) file the same promoter/manager on every
  // filing under that sponsor; collapse those into one row per unique person+role+SPV
  // rather than showing the same name once per underlying filing.
  const grouped = useMemo<GroupedPerson[]>(() => {
    const byKey = new Map<string, GroupedPerson>();
    for (const d of data) {
      const key = `${d.spvName}|${d.personOrEntity}|${d.relationship}|${d.kind}`;
      const existing = byKey.get(key);
      if (existing) existing.filingCount += 1;
      else byKey.set(key, { ...d, filingCount: 1 });
    }
    return Array.from(byKey.values());
  }, [data]);

  const kindCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of grouped) counts.set(d.kind, (counts.get(d.kind) ?? 0) + 1);
    return counts;
  }, [grouped]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return grouped.filter((d) => {
      if (kind !== "all" && d.kind !== kind) return false;
      if (!q) return true;
      return d.spvName.toLowerCase().includes(q) || d.personOrEntity.toLowerCase().includes(q);
    });
  }, [grouped, kind, query]);

  const visible = filtered.slice(0, visibleCount);
  const kinds = Array.from(kindCounts.keys()) as SpvRelatedPerson["kind"][];

  function updateKind(k: "all" | SpvRelatedPerson["kind"]) {
    setKind(k);
    setVisibleCount(PAGE_SIZE);
  }
  function updateQuery(q: string) {
    setQuery(q);
    setVisibleCount(PAGE_SIZE);
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          <button
            onClick={() => updateKind("all")}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              kind === "all"
                ? "border-foreground bg-foreground text-background"
                : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
            }`}
          >
            All ({grouped.length})
          </button>
          {kinds.map((k) => (
            <button
              key={k}
              onClick={() => updateKind(k)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                kind === k
                  ? "border-foreground bg-foreground text-background"
                  : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
              }`}
            >
              {KIND_LABELS[k]} ({kindCounts.get(k)})
            </button>
          ))}
        </div>
        <div className="w-full sm:w-64">
          <SearchInput value={query} onChange={updateQuery} placeholder="Search SPV or person..." />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full min-w-[800px] text-left text-sm">
          <thead>
            <tr className="whitespace-nowrap bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
              <th className="px-5 py-3 font-medium">SPV</th>
              <th className="px-5 py-3 font-medium">Person / Entity</th>
              <th className="px-5 py-3 font-medium">Relationship</th>
              <th className="px-5 py-3 font-medium">Role Type</th>
              <th className="px-5 py-3 font-medium">City</th>
              <th className="px-5 py-3 font-medium">State</th>
              <th className="px-5 py-3 text-right font-medium">Filings</th>
              <th className="px-5 py-3 font-medium">LinkedIn</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((d, i) => (
              <tr
                key={`${d.spvName}-${d.personOrEntity}-${d.relationship}-${d.kind}`}
                className={i > 0 ? "border-t border-dashed border-zinc-200 dark:border-zinc-800" : ""}
              >
                <td className="px-5 py-3 text-foreground">{d.spvName}</td>
                <td className="px-5 py-3 font-medium text-foreground">{d.personOrEntity}</td>
                <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{d.relationship}</td>
                <td className="px-5 py-3">
                  <span className="rounded-full border border-zinc-300 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                    {KIND_LABELS[d.kind]}
                  </span>
                </td>
                <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{d.city ?? "—"}</td>
                <td className="px-5 py-3 text-zinc-600 dark:text-zinc-400">{d.state ?? "—"}</td>
                <td className="px-5 py-3 text-right text-zinc-600 dark:text-zinc-400">{d.filingCount}</td>
                <td className="whitespace-nowrap px-5 py-3">
                  {(() => {
                    const url = getSpvLinkedinUrl(d.personOrEntity);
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
                        href={spvLinkedinSearchUrl(d.personOrEntity)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="No verified profile yet: opens a LinkedIn search"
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

      <div className="mt-2 flex items-center justify-between">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Showing {visible.length} of {filtered.length} unique entries ({data.length} total filing mentions).
        </p>
        {visibleCount < filtered.length && (
          <button
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-600 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
          >
            Show more
          </button>
        )}
      </div>
    </div>
  );
}
