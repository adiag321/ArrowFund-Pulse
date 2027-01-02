import { PriceCheckList } from "@/components/PriceMap";
import { formatCompactUsd, formatDate } from "@/lib/pricing";
import type { DeskBlock, DeskBuyer } from "@/types/dealDesk";

function Points({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** Everything about one block: score, buyers, price check, what to ask, terms. */
export function BlockDetail({ block: b, buyers }: { block: DeskBlock; buyers: DeskBuyer[] }) {
  const ask = b.ppsBasis ? [...b.missing, `The exact price per share. How we got ours: ${b.ppsBasis}`] : b.missing;
  return (
    <div className="grid gap-x-12 gap-y-6 pb-6 pt-2 lg:grid-cols-2">
      <div className="space-y-5">
        <div>
          <h4 className="text-sm font-semibold text-foreground">How it scored {b.score} out of 100</h4>
          <dl className="mt-2 space-y-2">
            {b.scores.map((s) => (
              <div key={s.label} className="grid grid-cols-[5rem_1fr_3rem] items-baseline gap-x-3 text-sm">
                <dt className="text-foreground">{s.label}</dt>
                <dd className="text-zinc-600 dark:text-zinc-400">
                  {s.why}
                  <span className="mt-1 block h-1 rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden>
                    <span className="block h-1 rounded-full bg-foreground" style={{ width: `${(s.got / s.max) * 100}%` }} />
                  </span>
                </dd>
                <dd className="text-right tabular-nums text-foreground">
                  {s.got}/{s.max}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <Points title={b.group === "closed" ? "Why it is closed" : "Why it is a pass"} items={b.reasons} />
        <Points title="Check this" items={b.checks} />
        <Points title="Ask the seller" items={ask} />
        <Points title="Also in Attio as" items={b.alsoListed} />
      </div>
      <div className="space-y-5">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            {buyers.length ? `Who may buy it (${buyers.length})` : "Who may buy it"}
          </h4>
          {buyers.length ? (
            <ul className="mt-1 max-h-72 divide-y divide-zinc-100 overflow-y-auto pr-2 dark:divide-zinc-900">
              {buyers.map((buyer, n) => (
                <li key={buyer.url ?? n} className="py-2 text-sm">
                  {buyer.url ? (
                    <a href={buyer.url} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground hover:underline">
                      {buyer.name}
                    </a>
                  ) : (
                    <span className="font-medium text-foreground">{buyer.name}</span>
                  )}
                  <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                    {[buyer.status, buyer.sizeUsd && formatCompactUsd(buyer.sizeUsd), `${buyer.recent ? "Last activity" : "Older, last activity"} ${formatDate(buyer.lastAt)}`].filter(Boolean).join(" · ")}
                  </span>
                  {buyer.terms && <span className="mt-0.5 line-clamp-2 block text-xs text-zinc-600 dark:text-zinc-400">{buyer.terms}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">No interest in this company is logged in Attio.</p>
          )}
        </div>
        {b.priceCheck && (
          <div>
            <h4 className="text-sm font-semibold text-foreground">Price check</h4>
            <PriceCheckList block={b} />
          </div>
        )}
        {b.terms && (
          <details>
            <summary className="w-fit cursor-pointer text-sm font-semibold text-foreground">Terms from Attio</summary>
            <p className="mt-1 whitespace-pre-line break-words text-sm text-zinc-600 dark:text-zinc-400">{b.terms}</p>
          </details>
        )}
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {b.contacts.length > 0 && <span className="block">Contact: {b.contacts.join(", ")}</span>}
          Added {formatDate(b.addedAt)}
          {b.activeAt.slice(0, 10) > b.addedAt.slice(0, 10) && `, last update ${formatDate(b.activeAt)}`}
          {b.attioUrl && (
            <>
              {" · "}
              <a href={b.attioUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline underline-offset-4">
                Open in Attio
              </a>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
