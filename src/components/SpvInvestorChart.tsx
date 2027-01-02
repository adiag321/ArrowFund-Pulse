"use client";

import { useMemo, useState } from "react";
import type { SpvFiling } from "@/types/companyDetail";

const TOP_N = 10;

export function SpvInvestorChart({ filings }: { filings: SpvFiling[] }) {
  const years = useMemo(() => Array.from(new Set(filings.map((f) => f.filingYear))).sort((a, b) => b - a), [filings]);

  const [year, setYear] = useState<"all" | number>("all");
  const [hovered, setHovered] = useState<string | null>(null);

  const data = useMemo(() => {
    const scoped = year === "all" ? filings : filings.filter((f) => f.filingYear === year);
    const byName = new Map<string, { investors: number; spvCount: number }>();
    for (const f of scoped) {
      const existing = byName.get(f.name);
      if (existing) {
        existing.investors += f.investors;
        existing.spvCount += 1;
      } else {
        byName.set(f.name, { investors: f.investors, spvCount: 1 });
      }
    }
    return Array.from(byName.entries())
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.investors - a.investors)
      .slice(0, TOP_N);
  }, [filings, year]);

  const maxInvestors = Math.max(...data.map((d) => d.investors), 1);

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1">
        <button
          onClick={() => setYear("all")}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            year === "all"
              ? "border-foreground bg-foreground text-background"
              : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
          }`}
        >
          All years
        </button>
        {years.map((y) => (
          <button
            key={y}
            onClick={() => setYear(y)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              year === y
                ? "border-foreground bg-foreground text-background"
                : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
            }`}
          >
            {y}
          </button>
        ))}
      </div>

      {data.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">No SPV filings for {year}.</p>
      ) : (
        <div className="space-y-2.5">
          {data.map((d) => {
            const widthPct = (d.investors / maxInvestors) * 100;
            const isHovered = hovered === d.name;
            return (
              <div
                key={d.name}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap"
                onMouseEnter={() => setHovered(d.name)}
                onMouseLeave={() => setHovered(null)}
              >
                <p
                  className="w-full shrink-0 truncate sm:w-56 sm:text-right text-xs text-zinc-600 dark:text-zinc-400"
                  title={d.name}
                >
                  {d.name}
                </p>
                <div className="h-5 flex-1 rounded-sm bg-zinc-100 dark:bg-zinc-900">
                  <div
                    className={`h-5 rounded-r-sm transition-colors ${isHovered ? "bg-accent" : "bg-accent/80"}`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
                <div className="w-24 shrink-0 sm:w-32 text-xs text-zinc-500 dark:text-zinc-400">
                  <span className="font-semibold text-foreground">{d.investors}</span> investor{d.investors === 1 ? "" : "s"}
                  {isHovered && d.spvCount > 1 && (
                    <span className="ml-1 text-zinc-400 dark:text-zinc-500">· {d.spvCount} filings</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
