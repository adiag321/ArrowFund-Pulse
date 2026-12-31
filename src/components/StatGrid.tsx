export type Stat = { icon: React.ReactNode; label: string; value: React.ReactNode; badge?: React.ReactNode; caption: React.ReactNode };

// The box of headline numbers at the top of a company page, with a note underneath.
export function StatGrid({ stats, note }: { stats: Stat[]; note: React.ReactNode }) {
  return (
    <div className="mt-8 overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800">
      <div className="grid grid-cols-1 divide-y divide-zinc-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0 dark:divide-zinc-800">
        {stats.map((stat) => (
          <div key={stat.label} className="flex flex-col gap-2.5 p-6">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/10 text-accent">
                <svg viewBox="0 0 24 24" className="h-4 w-4">
                  {stat.icon}
                </svg>
              </span>
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{stat.label}</p>
            </div>
            <p className="font-heading text-3xl font-bold leading-none text-foreground">{stat.value}</p>
            {stat.badge}
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{stat.caption}</p>
          </div>
        ))}
      </div>
      <p className="border-t border-zinc-200 bg-zinc-50 px-6 py-3 text-xs leading-relaxed text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        {note}
      </p>
    </div>
  );
}
