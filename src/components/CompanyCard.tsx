import Link from "next/link";
import type { Company } from "@/types/company";

function Initial({ name }: { name: string }) {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-zinc-300 font-heading text-lg font-bold text-foreground dark:border-zinc-700">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

export function CompanyCard({ company }: { company: Company }) {
  return (
    <div className="flex flex-col rounded-xl border border-zinc-200 bg-background p-5 dark:border-zinc-800">
      <Initial name={company.name} />
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="font-heading text-lg font-bold leading-snug text-foreground">{company.name}</h3>
        {company.publicListing && (
          <span className="rounded-full bg-accent/10 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-accent">
            Public
          </span>
        )}
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{company.description}</p>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
        <span>
          Region: <span className="font-medium text-foreground">{company.region}</span>
        </span>
        <span>
          Industry: <span className="font-medium text-foreground">{company.sector}</span>
        </span>
      </div>

      <div className="mt-4 flex items-center justify-between">
        <Link
          href={`/companies/${company.id}`}
          className="rounded-full border border-zinc-300 px-3.5 py-1.5 text-sm font-medium text-foreground hover:border-accent hover:text-accent dark:border-zinc-700"
        >
          More Info
        </Link>
        <span className="font-mono text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{company.valuation}</span>
      </div>
    </div>
  );
}
