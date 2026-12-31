// The key above a company's price chart: what the line and each kind of dot stand for.
export type KeyItem = { label: string; color: string; shape: "line" | "dot" | "hollow" };

export function ChartKey({ items }: { items: KeyItem[] }) {
  return (
    <ul aria-label="Chart key" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-600 dark:text-zinc-400">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          {i.shape === "line" ? (
            <span aria-hidden className="inline-block h-0.5 w-5 rounded-full" style={{ background: i.color }} />
          ) : (
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: i.color, background: i.shape === "dot" ? i.color : "transparent" }} />
          )}
          {i.label}
        </li>
      ))}
    </ul>
  );
}
