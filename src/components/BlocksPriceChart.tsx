"use client";

import { useEffect, useRef, useState } from "react";
import { ChartKey, type KeyItem } from "@/components/ChartKey";
import { PriceHistoryChart, BLOCK_STATUS_COLORS, NO_PRICE_COLOR, blockColor } from "@/components/PriceHistoryChart";
import { formatPps } from "@/lib/clarity";
import { formatDate } from "@/lib/pricing";
import type { Block } from "@/types/block";
import type { ClarityPricePoint } from "@/types/clarity";

// Two decimals (unlike formatCompactUsd), so a $1.47T deal doesn't read as $1.5T.
const formatDealUsd = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n)}`;

type State = { blocks: Block[]; failed: boolean; loading: boolean };
type Card = { ids: string[]; left: number; top: number; width: number };

const CARD_WIDTH = 420;
const CLOSE_DELAY_MS = 250; // time to move the cursor from a dot onto its card

// A dot this far from the price line (on its own date and today) is almost always a pre-split price or a typo, and would
// flatten the whole chart. Those blocks are listed underneath instead.
const MAX_RATIO = 5;

// Blocks with no price are always drawn, in the chart's "No price" row.
function isPlottable(block: Block, history: ClarityPricePoint[]): boolean {
  if (block.pps === null || history.length === 0) return true;
  const day = block.date.slice(0, 10);
  const then = history.filter((p) => p.date <= day).at(-1) ?? history[0];
  return [then, history[history.length - 1]].some(({ price }) => block.pps! <= price * MAX_RATIO && block.pps! >= price / MAX_RATIO);
}

// Told apart by size: a pre-split price is about `factor` times the first share price.
function afterSplit(block: Block, history: ClarityPricePoint[], factor: number): Block {
  if (block.pps === null || history.length === 0 || block.pps < (history[0].price * factor) / 3) return block;
  const note = `${formatPps(block.pps)} before the ${factor}-for-1 stock split`;
  return { ...block, pps: block.pps / factor, splitNote: note };
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function BlockDetails({ block }: { block: Block }) {
  return (
    <article className="p-4">
      <h4 className="font-heading text-base font-bold text-foreground">{block.name}</h4>
      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: blockColor(block.status) }} />
        {[block.status ?? "No status", block.classification, `Added ${formatDate(block.date)}`].filter(Boolean).join(" · ")}
      </p>
      <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Contact">
          {block.contacts.length > 0 ? block.contacts.map((c) => `${c.name} (${c.role})`).join("\n") : "Not linked in Attio"}
        </Field>
        <Field label="Price per share">
          {block.pps !== null ? `${block.ppsBasis ? "~" : ""}${formatPps(block.pps)}` : "Not stated"}
          {block.splitNote && <span className="block text-xs text-zinc-500 dark:text-zinc-400">{block.splitNote}</span>}
          {block.ppsBasis && <span className="block text-xs text-zinc-500 dark:text-zinc-400">{block.ppsBasis}</span>}
          {block.priceNeedsCheck && (
            <span className="block text-xs text-zinc-500 dark:text-zinc-400">More than one price in the terms; check below</span>
          )}
        </Field>
        <Field label="Valuation">{block.valuationUsd !== null ? formatDealUsd(block.valuationUsd) : "Not stated"}</Field>
        <Field label="Block size">{block.sizeUsd !== null ? formatDealUsd(block.sizeUsd) : "Not stated"}</Field>
        {block.firm && <Field label="Firm">{block.firm}</Field>}
        {block.sellerFund && <Field label="Seller fund">{block.sellerFund}</Field>}
        {block.externalOwner && <Field label="External owner">{block.externalOwner}</Field>}
        {block.source && <Field label="Source">{block.source}</Field>}
      </dl>
      <dl className="mt-4 space-y-4">
        {block.terms && <Field label="Terms">{block.terms}</Field>}
        {block.statusUpdate && <Field label="Status update">{block.statusUpdate}</Field>}
        {block.overview && <Field label="Overview">{block.overview}</Field>}
      </dl>
      {block.attioUrl && (
        <a href={block.attioUrl} target="_blank" rel="noreferrer" className="mt-4 inline-block text-sm font-medium text-accent hover:underline">
          Open in Attio →
        </a>
      )}
    </article>
  );
}

// The company's price chart with its Attio blocks as dots. `fallback` is for companies with no real
// price line: it is shown only when they have no blocks.
export function BlocksPriceChart({
  companyId,
  companyName,
  history,
  fallback,
  listed,
}: {
  companyId: string;
  companyName: string;
  history: ClarityPricePoint[];
  fallback?: React.ReactNode;
  // Set when `history` is the real share price of a listed company; `split` is its stock split before listing.
  listed?: { split?: { factor: number } };
}) {
  const [state, setState] = useState<State>({ blocks: [], failed: false, loading: true });
  const [card, setCard] = useState<Card | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch(`/api/blocks/${companyId}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setState({ blocks: ((await res.json()) as { blocks: Block[] }).blocks, failed: false, loading: false });
      } catch {
        if (!controller.signal.aborted) setState({ blocks: [], failed: true, loading: false });
      }
    })();
    return () => controller.abort();
  }, [companyId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setCard(null);
    // A finger never "leaves" a dot: tapping anywhere else closes the card.
    const onTap = (e: PointerEvent) => e.pointerType === "touch" && !cardRef.current?.contains(e.target as Node) && setCard(null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onTap);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onTap);
      clearTimeout(closeTimer.current);
    };
  }, []);

  const keepOpen = () => clearTimeout(closeTimer.current);
  const closeSoon = () => {
    keepOpen();
    closeTimer.current = setTimeout(() => setCard(null), CLOSE_DELAY_MS);
  };
  function show(ids: string[], anchor: Element) {
    keepOpen();
    const wrap = wrapRef.current?.getBoundingClientRect();
    if (!wrap) return;
    const dot = anchor.getBoundingClientRect();
    const width = Math.min(CARD_WIDTH, wrap.width);
    const centre = dot.left + Math.min(dot.width, width) / 2 - wrap.left;
    setCard({ ids, width, top: dot.bottom - wrap.top + 6, left: Math.max(0, Math.min(centre - width / 2, wrap.width - width)) });
  }

  const { blocks: loaded, failed, loading } = state;
  const factor = listed?.split?.factor;
  // Private prices from before the split are drawn at their value after it; the card shows both.
  const blocks = factor ? loaded.map((b) => afterSplit(b, history, factor)) : loaded;
  const selectedIds = card?.ids ?? [];
  const dots = blocks.filter((b) => isPlottable(b, history));
  const unplotted = blocks.filter((b) => !isPlottable(b, history));
  const selected = blocks.filter((b) => selectedIds.includes(b.id));
  const priced = dots.filter((b) => b.pps !== null);
  const statuses = Object.keys(BLOCK_STATUS_COLORS).filter((s) => priced.some((b) => b.status === s));
  const keyItems: KeyItem[] = [
    ...(history.length > 0 ? [{ label: listed ? "Share price" : "Price per share (est.)", color: "var(--accent)", shape: "line" } as const] : []),
    ...statuses.map((s) => ({ label: `${s} block`, color: BLOCK_STATUS_COLORS[s], shape: "dot" }) as const),
    ...(priced.some((b) => !BLOCK_STATUS_COLORS[b.status ?? ""]) ? [{ label: "Block, other or no status", color: blockColor(null), shape: "dot" } as const] : []),
    ...(priced.some((b) => b.ppsBasis) ? [{ label: "Hollow: price worked out from the valuation or a round", color: "#71717a", shape: "hollow" } as const] : []),
    ...(dots.length > priced.length ? [{ label: "Block with no price", color: NO_PRICE_COLOR, shape: "dot" } as const] : []),
  ];

  return (
    <div ref={wrapRef} className="relative">
      {fallback && loading ? (
        <div className="flex h-72 items-center justify-center rounded-xl border border-zinc-200 text-sm text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          Loading chart…
        </div>
      ) : fallback && dots.length === 0 ? (
        fallback
      ) : (
        <div className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
          <PriceHistoryChart
            history={history}
            companyName={companyName}
            blocks={dots}
            selectedIds={selectedIds}
            onShowBlocks={show}
            onLeaveBlocks={closeSoon}
            title={listed ? "Share price" : undefined}
            chartKey={<ChartKey items={keyItems} />}
          />
          {dots.length > 0 && <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">Hover over or tap a dot to see the block&apos;s details.</p>}
        </div>
      )}
      {failed && <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">Blocks couldn&apos;t be loaded from Attio.</p>}

      {unplotted.length > 0 && (
        <details className="mt-3 rounded-xl border border-zinc-200 px-5 py-3 dark:border-zinc-800">
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            {unplotted.length} {unplotted.length === 1 ? "block" : "blocks"} not on the chart (price too far from the price line)
          </summary>
          <ul className="mt-3 space-y-1">
            {unplotted.map((b) => (
              <li key={b.id}>
                <button
                  onMouseEnter={(e) => show([b.id], e.currentTarget)}
                  onMouseLeave={closeSoon}
                  onFocus={(e) => show([b.id], e.currentTarget)}
                  onBlur={closeSoon}
                  onClick={(e) => show([b.id], e.currentTarget)}
                  className="text-left text-sm text-zinc-600 hover:text-accent dark:text-zinc-400">
                  {b.name}
                  {b.pps !== null ? ` · ${formatPps(b.pps)}` : ""}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {card && selected.length > 0 && (
        <div
          ref={cardRef}
          role="dialog"
          aria-label="Block details"
          onMouseEnter={keepOpen}
          onMouseLeave={closeSoon}
          onFocus={keepOpen}
          onBlur={closeSoon}
          style={{ left: card.left, top: card.top, width: card.width }}
          className="absolute z-10 max-h-96 divide-y divide-zinc-200 overflow-y-auto rounded-xl border border-zinc-200 bg-background shadow-lg dark:divide-zinc-800 dark:border-zinc-700"
        >
          {selected.length > 1 && (
            <p className="px-4 py-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">{selected.length} blocks at this point</p>
          )}
          {selected.map((b) => (
            <BlockDetails key={b.id} block={b} />
          ))}
        </div>
      )}
    </div>
  );
}
