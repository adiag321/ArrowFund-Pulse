"use client";

import { useMemo, useState } from "react";
import type { Company } from "@/types/company";
import { Eyebrow, CheckboxRow } from "./FilterSidebar";
import { SearchInput } from "./SearchInput";
import { CompanyCard } from "./CompanyCard";
import { COMPANIES_AS_OF } from "@/lib/companies";
import { formatDate } from "@/lib/pricing";

export function CompanyDirectory({ companies }: { companies: Company[] }) {
  const [selectedSectors, setSelectedSectors] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [showSectors, setShowSectors] = useState(false); // phones and tablets: the list opens on tap

  const sectors = useMemo(() => Array.from(new Set(companies.map((c) => c.sector))).sort(), [companies]);

  const toggleSector = (sector: string) => {
    setSelectedSectors((prev) => {
      const next = new Set(prev);
      if (next.has(sector)) next.delete(sector);
      else next.add(sector);
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return companies
      .filter((c) => selectedSectors.size === 0 || selectedSectors.has(c.sector))
      .filter((c) => !q || c.name.toLowerCase().includes(q))
      .sort((a, b) => b.valuationUsd - a.valuationUsd);
  }, [companies, selectedSectors, query]);

  return (
    <div className="flex w-full flex-col">
      <div className="border-b border-zinc-200 px-6 py-4 sm:px-10 lg:px-16 dark:border-zinc-800">
        <h2 className="font-heading text-lg font-bold text-foreground">Companies</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {companies.length} companies, ranked by valuation. Those with no public valuation come last.
        </p>
      </div>

      <div className="flex w-full flex-col lg:flex-row">
        <aside className="w-full shrink-0 border-b border-zinc-200 px-6 py-3 lg:w-72 lg:py-6 lg:border-b-0 lg:border-r lg:px-8 dark:border-zinc-800">
          <div className="flex flex-col gap-6 roomy:sticky roomy:top-[calc(var(--header-h)+1rem)]">
            <div>
              <div className="hidden lg:block">
                <Eyebrow>Industry</Eyebrow>
              </div>
              <button onClick={() => setShowSectors(!showSectors)} aria-expanded={showSectors} className="flex w-full items-center justify-between gap-3 py-1.5 text-left text-sm lg:hidden">
                <span className="min-w-0 truncate">
                  <span className="text-zinc-500 dark:text-zinc-400">Industry:</span>{" "}
                  <span className="font-medium text-foreground">{selectedSectors.size ? [...selectedSectors].join(", ") : "All"}</span>
                </span>
                <span aria-hidden className={`text-zinc-400 transition-transform ${showSectors ? "-rotate-90" : "rotate-90"}`}>›</span>
              </button>
              <div className={`${showSectors ? "flex" : "hidden"} mt-1 max-h-96 flex-col gap-0.5 overflow-y-auto pr-1 lg:mt-0 lg:flex`}>
                <CheckboxRow
                  checked={selectedSectors.size === 0}
                  label="All"
                  onClick={() => setSelectedSectors(new Set())}
                />
                {sectors.map((sector) => (
                  <CheckboxRow
                    key={sector}
                    checked={selectedSectors.has(sector)}
                    label={sector}
                    onClick={() => toggleSector(sector)}
                  />
                ))}
              </div>
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <div className="sticky top-(--header-h) z-10 border-b border-zinc-200 bg-background/90 px-6 py-3 short:static lg:py-4 backdrop-blur sm:px-8 dark:border-zinc-800">
            <SearchInput value={query} onChange={setQuery} placeholder="Search companies…" />
            <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">Valuations as of {formatDate(COMPANIES_AS_OF)}, or the latest known round valuation for newer additions.</p>
          </div>

          {filtered.length === 0 ? (
            <p className="px-6 py-16 text-center text-sm text-zinc-500 sm:px-8 dark:text-zinc-400">
              No companies match your filters.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 p-6 sm:p-8 md:grid-cols-2">
              {filtered.map((company) => (
                <CompanyCard key={company.id} company={company} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
