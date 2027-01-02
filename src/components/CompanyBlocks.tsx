"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { BlockDetail } from "@/components/BlockDetail";
import { CALLS, formatPps, groupOf, costText, priceFacts, rangeText } from "@/components/PriceMap";
import { formatCompactUsd, formatDate } from "@/lib/pricing";
import type { DealDeskData, DeskBlock } from "@/types/dealDesk";

const SHOWN = 5;

/** The open blocks of one company, the one to go for first. */
const inOrder = (blocks: DeskBlock[]) =>
  blocks
    .filter((b) => b.group !== "closed")
    .sort((a, b) => Number(b.offer?.best ?? false) - Number(a.offer?.best ?? false) || Number(a.group === "pass") - Number(b.group === "pass") || b.score - a.score || (a.costPps ?? Infinity) - (b.costPps ?? Infinity));

/** What the best one does better than the others, in a few words. */
function whyBest(best: DeskBlock, others: DeskBlock[]): string {
  const points = (b: DeskBlock, label: string) => b.scores.find((s) => s.label === label)?.got ?? 0;
  const top = (label: string) => others.every((o) => points(best, label) >= points(o, label)) && others.some((o) => points(best, label) > points(o, label));
  const wins = [best.offer?.rank === 1 && "lowest price", top("Structure") && "best structure", top("Fees") && "best fees", top("Complete") && "most complete details"].filter(Boolean);
  return wins.length ? wins.join(", ") : "highest score of those with a price, fees and structure";
}

/** One company: its blocks in a short list, and everything about the chosen one next to it (below it on small screens). */
export function CompanyBlocks({ companyKey, data, onClose }: { companyKey: string; data: DealDeskData; onClose: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const detail = useRef<HTMLElement>(null);
  const list = inOrder(data.blocks.filter((b) => b.companyKey === companyKey));
  const chosen = list.find((b) => b.id === picked) ?? list[0];
  if (!chosen) return null;
  const best = list.find((b) => b.offer?.best);
  const buyers = data.buyers[companyKey] ?? [];
  const market = data.market[companyKey];
  const round = data.rounds[companyKey];
  const unclear = list.find((b) => b.marketRange)?.marketRange;
  const roundPrice = round && [round.pps && `${round.estimated ? "about " : ""}${formatPps(round.pps)} a share`, round.valuationUsd && `${formatCompactUsd(round.valuationUsd)} valuation`].filter(Boolean).join(", ");
  const choose = (b: DeskBlock) => {
    setPicked(b.id);
    if (window.matchMedia("(width < 64rem)").matches) detail.current?.scrollIntoView({ behavior: "smooth" });
  };
  return (
    <section aria-label={`${chosen.companyName}: its blocks`}>
      <button onClick={onClose} className="cursor-pointer text-sm text-zinc-500 hover:text-foreground dark:text-zinc-400">
        ← All blocks
      </button>
      <h2 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-foreground">
        {chosen.companyId ? (
          <Link href={`/companies/${chosen.companyId}`} className="hover:underline">
            {chosen.companyName}
          </Link>
        ) : (
          chosen.companyName
        )}
      </h2>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        {unclear ? rangeText(unclear) : market ? `Market price ${formatPps(market.price)}` : "No recent market price"}
        {round && ` · ${round.reported ? "Round in the news, not closed" : "Newest round"}: ${round.label}${round.date ? `, ${formatDate(round.date)}` : ""}${roundPrice ? `, ${roundPrice}` : ""}`}
      </p>
      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-12">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {list.length} {list.length === 1 ? "block" : "blocks"}
            {list.length > 1 && <span className="font-normal text-zinc-500 dark:text-zinc-400">{best ? ", best one first" : ", highest score first"}</span>}
          </h3>
          <ul className="mt-2 space-y-1">
            {list.slice(0, all ? undefined : SHOWN).map((b) => (
              <li key={b.id}>
                <button
                  onClick={() => choose(b)}
                  aria-pressed={b === chosen}
                  className={`flex w-full cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-left ${b === chosen ? "border-foreground" : "border-transparent hover:border-zinc-300 dark:hover:border-zinc-700"}`}
                >
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${groupOf(b.group).dot}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{b.name}</span>
                    <span className="block text-sm text-zinc-600 dark:text-zinc-400">
                      {b.pps === null && b.valuationUsd === null ? "No price given" : `${costText(b)} · ${CALLS[b.call]}`}
                    </span>
                    <span className="block text-sm text-zinc-600 dark:text-zinc-400">
                      {[b.structure ?? "Structure: ask", b.fees ? `Fees ${b.fees}` : "Fees: ask", b.sizeUsd === null ? "Size: ask" : formatCompactUsd(b.sizeUsd)].join(" · ")}
                    </span>
                    {b === best && list.length > 1 && <span className="block text-sm font-semibold text-accent">Best one: {whyBest(b, list.filter((o) => o !== b && o.costPps !== null))}</span>}
                  </span>
                  <span className="font-heading text-lg font-semibold tabular-nums text-foreground" title="Score out of 100">
                    {b.score}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {list.length > SHOWN && (
            <button onClick={() => setAll(!all)} className="mt-2 cursor-pointer px-3 text-sm font-medium text-foreground underline underline-offset-4">
              {all ? "Show fewer" : `Show all ${list.length}`}
            </button>
          )}
          <p className="mt-3 px-3 text-xs text-zinc-500 dark:text-zinc-400">The number on the right is the score out of 100. &quot;~&quot; before a price means we estimated it. Fees like 10/0/25 mean 10% upfront, 0% a year and 25% of the profit; with two numbers, the upfront fee is not stated.</p>
        </div>
        <article ref={detail} className="min-w-0 scroll-mt-[calc(var(--header-h)+1rem)]">
          <h3 className="break-words text-lg font-semibold text-foreground">{chosen.name}</h3>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            {[groupOf(chosen.group).label, chosen.structure ?? "Structure not known", chosen.fees ? `Fees ${chosen.fees}` : "Fees not known", chosen.sizeUsd === null ? "Size not known" : formatCompactUsd(chosen.sizeUsd)].join(" · ")}
          </p>
          {priceFacts(chosen) && <p className="mt-1 text-sm text-foreground">{priceFacts(chosen)}</p>}
          <div className="mt-3">
            <BlockDetail block={chosen} buyers={buyers} />
          </div>
        </article>
      </div>
    </section>
  );
}
