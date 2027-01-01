"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { SearchInput } from "@/components/SearchInput";
import { formatCompactUsd, formatDate } from "@/lib/pricing";
import type { DealDeskData, DeskBlock, DeskBuyer, DeskGroup } from "@/types/dealDesk";

const GROUPS: { id: DeskGroup; label: string; why: string; dot: string }[] = [
  { id: "priority", label: "Priority", why: "High score, and the price, fees and structure are known. Start here.", dot: "bg-[#ff4d23]" },
  { id: "consider", label: "Worth a look", why: "The key facts are known, but the score is lower: often a higher price or fewer buyers.", dot: "bg-[#2563eb]" },
  { id: "info", label: "Needs information", why: "Could be good, but something is missing or looks off. Each one says what to ask or check.", dot: "border-2 border-zinc-500 bg-background" },
  { id: "pass", label: "Pass", why: "Too expensive, no buyers, or the company is now public. Each one says why.", dot: "bg-zinc-300 dark:bg-zinc-700" },
  { id: "closed", label: "Closed", why: "Sold, reserved or withdrawn.", dot: "bg-zinc-300 dark:bg-zinc-700" },
];
const groupOf = (id: DeskGroup) => GROUPS.find((g) => g.id === id)!;
const REFRESH_MS = 2 * 60 * 1000;
const PAGE = 40;
const ROWS = 12;
const EDGE = 0.5; // the chart ends at 50% below and above market
const DOT = 13; // room one dot needs, in pixels

// Not imported from lib/clarity.ts: that would load every company's price history on this page.
const formatPps = (price: number) => `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const marketText = (v: number) => (Math.abs(v) < 0.005 ? "At market" : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? "below" : "above"} market`);
const priceText = (b: DeskBlock) => (b.pps === null ? "No price" : `${b.ppsBasis ? "~" : ""}${formatPps(b.pps)}`);
const at = (v: number) => ((Math.max(-EDGE, Math.min(EDGE, v)) + EDGE) / (2 * EDGE)) * 100;

/** Dots that would touch are stacked, so each one stays visible and clickable. */
function placed(blocks: DeskBlock[], width: number) {
  const ends: number[] = []; // where the last dot of each line sits
  const dots = [...blocks]
    .sort((a, b) => a.vsMarket! - b.vsMarket!)
    .map((block) => {
      const x = at(block.vsMarket!);
      const px = (x / 100) * width;
      const free = ends.findIndex((end) => px - end >= DOT);
      const line = free >= 0 ? free : ends.length;
      ends[line] = px;
      return { block, x, line };
    });
  const height = Math.max(48, ends.length * DOT + 16);
  // Lines go middle, above, below, above...
  return { height, dots: dots.map(({ block, x, line }) => ({ block, x, y: height / 2 + (ends.length % 2 ? 0 : DOT / 2) + Math.ceil(line / 2) * DOT * (line % 2 ? -1 : 1) })) };
}
type Dot = ReturnType<typeof placed>["dots"][number];

/** The dot closest to the pointer, so nobody has to hit it exactly. */
function nearest(e: React.MouseEvent<HTMLElement>, dots: Dot[]): DeskBlock | null {
  const box = e.currentTarget.getBoundingClientRect();
  const far = (d: Dot) => Math.hypot((d.x / 100) * box.width - (e.clientX - box.left), d.y - (e.clientY - box.top));
  const best = dots.reduce((a, b) => (far(b) < far(a) ? b : a));
  return far(best) <= 24 ? best.block : null;
}

function PriceMap({ blocks, buyers, onPick }: { blocks: DeskBlock[]; buyers: Record<string, DeskBuyer[]>; onPick: (b: DeskBlock) => void }) {
  const [all, setAll] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    if (!plot.current) return;
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watch.observe(plot.current);
    return () => watch.disconnect();
  }, []);
  const rows = useMemo(() => {
    const byCompany = new Map<string, DeskBlock[]>();
    // `blocks` is best first, so the companies come out in order of their best block.
    for (const b of blocks) {
      if (b.vsMarket === null || b.group === "pass" || b.group === "closed") continue;
      byCompany.set(b.companyKey, [...(byCompany.get(b.companyKey) ?? []), b]);
    }
    return [...byCompany.values()].map((list) => ({ key: list[0].companyKey, name: list[0].companyName, ...placed(list, width) }));
  }, [blocks, width]);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, ROWS);
  return (
    <section className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
      <h2 className="font-heading text-lg font-semibold text-foreground">Which blocks are cheaper than the market?</h2>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Each dot is one block. Price includes the upfront fee when it is known. Click a dot to open the block.</p>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
        {GROUPS.slice(0, 3).map((g) => (
          <li key={g.id} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${g.dot}`} aria-hidden />
            {g.label}
          </li>
        ))}
      </ul>
      <div className="mt-4">
        <div className="flex text-xs text-zinc-500 dark:text-zinc-400">
          <span className="w-28 shrink-0 sm:w-48" />
          <span ref={plot} className="flex flex-1 justify-between whitespace-nowrap">
            <span>← Cheaper</span>
            <span className="font-medium text-foreground">
              Market<span className="hidden sm:inline"> price</span>
            </span>
            <span>
              <span className="hidden sm:inline">More expensive</span>
              <span className="sm:hidden">Dearer</span> →
            </span>
          </span>
        </div>
        {shown.map((row) => (
          <div key={row.key} className="flex items-center border-b border-zinc-100 last:border-0 dark:border-zinc-900">
            <p className="w-28 shrink-0 pr-3 text-sm sm:w-48">
              <span className="block truncate font-medium text-foreground">{row.name}</span>
              <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                {buyers[row.key]?.length ?? 0} possible {buyers[row.key]?.length === 1 ? "buyer" : "buyers"}
              </span>
            </p>
            <div
              className={`relative flex-1 ${hover && row.dots.some((d) => d.block.id === hover) ? "cursor-pointer" : ""}`}
              style={{ height: row.height }}
              onPointerMove={(e) => setHover(nearest(e, row.dots)?.id ?? null)}
              onPointerLeave={() => setHover(null)}
              onClick={(e) => {
                const hit = e.target === e.currentTarget ? nearest(e, row.dots) : null;
                if (hit) onPick(hit);
              }}
            >
              {[25, 75].map((x) => (
                <span key={x} className="pointer-events-none absolute inset-y-0 w-px bg-zinc-100 dark:bg-zinc-900" style={{ left: `${x}%` }} />
              ))}
              <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-zinc-400 dark:bg-zinc-600" />
              {row.dots.map(({ block: b, x, y }) => (
                <button
                  key={b.id}
                  onClick={() => onPick(b)}
                  onFocus={() => setHover(b.id)}
                  onBlur={() => setHover(null)}
                  aria-label={`${b.name}: ${marketText(b.vsMarket!)}, score ${b.score}`}
                  className={`pointer-events-none absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center ${hover === b.id ? "z-10" : ""}`}
                  style={{ left: `${x}%`, top: y }}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ring-2 ring-background ${groupOf(b.group).dot} ${hover === b.id ? "scale-150" : ""}`} />
                  {hover === b.id && (
                    <span
                      className="pointer-events-none absolute top-6 w-60 rounded-lg border border-zinc-200 bg-background p-3 text-left text-xs shadow-lg dark:border-zinc-700"
                      // Centered on the dot (half of w-60 = 120, half of the button = 12), kept inside the chart.
                      style={{ left: Math.min(Math.max((x / 100) * width - 120, 0), width - 240) - (x / 100) * width + 12 }}
                    >
                      <span className="block text-sm font-semibold text-foreground">{marketText(b.vsMarket!)}</span>
                      <span className="mt-0.5 block text-zinc-600 dark:text-zinc-400">
                        {priceText(b)} against {formatPps(b.marketPps!)}
                      </span>
                      <span className="mt-1.5 block text-foreground">{b.name}</span>
                      <span className="mt-1 block text-zinc-600 dark:text-zinc-400">
                        Score {b.score} · {groupOf(b.group).label}
                      </span>
                      <span className="mt-1 block text-zinc-600 dark:text-zinc-400">
                        Added {formatDate(b.addedAt)}
                        {b.activeAt.slice(0, 10) > b.addedAt.slice(0, 10) && <span className="block">Updated {formatDate(b.activeAt)}</span>}
                      </span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="flex pt-1 text-xs tabular-nums text-zinc-500 dark:text-zinc-400" aria-hidden>
          <span className="w-28 shrink-0 sm:w-48" />
          <span className="relative h-4 flex-1">
            <span className="absolute left-0">50%+</span>
            <span className="absolute left-1/4 hidden -translate-x-1/2 sm:inline">25%</span>
            <span className="absolute left-1/2 -translate-x-1/2">0</span>
            <span className="absolute left-3/4 hidden -translate-x-1/2 sm:inline">25%</span>
            <span className="absolute right-0">50%+</span>
          </span>
        </div>
      </div>
      {rows.length > ROWS && (
        <button onClick={() => setAll(!all)} className="mt-3 cursor-pointer text-sm font-medium text-foreground underline underline-offset-4">
          {all ? "Show fewer companies" : `Show all ${rows.length} companies`}
        </button>
      )}
    </section>
  );
}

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

function Detail({ block: b, buyers }: { block: DeskBlock; buyers: DeskBuyer[] }) {
  const ask = b.ppsBasis ? [...b.missing, `The exact price per share. Ours is worked out: ${b.ppsBasis}`] : b.missing;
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
        {b.terms && (
          <div>
            <h4 className="text-sm font-semibold text-foreground">Terms</h4>
            <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-line break-words text-sm text-zinc-600 dark:text-zinc-400">{b.terms}</p>
          </div>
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

function BlockRow({ block: b, buyers, open, onToggle }: { block: DeskBlock; buyers: DeskBuyer[]; open: boolean; onToggle: () => void }) {
  const next = b.reasons[0] ?? (b.group === "info" ? (b.checks[0] ?? (b.missing.length ? `Ask for: ${b.missing.join("; ").toLowerCase().replace(/\bl(?=[12])/g, "L")}` : null)) : null);
  const facts = [b.structure ?? "Structure unknown", b.fees ? `Fees ${b.fees}` : "Fees unknown", b.sizeUsd === null ? "Size unknown" : formatCompactUsd(b.sizeUsd), `${buyers.length} possible ${buyers.length === 1 ? "buyer" : "buyers"}`];
  return (
    <li id={`block-${b.id}`} className="scroll-mt-60 sm:scroll-mt-32">
      <div className="grid grid-cols-[2.75rem_1fr] gap-x-4 py-4 sm:grid-cols-[2.75rem_1fr_11rem]">
        <span className="pt-0.5 font-heading text-2xl font-semibold tabular-nums text-foreground" title="Score out of 100">
          {b.score}
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 text-sm">
            <span className={`h-2.5 w-2.5 rounded-full ${groupOf(b.group).dot}`} aria-hidden />
            {b.companyId ? (
              <Link href={`/companies/${b.companyId}`} className="font-semibold text-foreground hover:underline">
                {b.companyName}
              </Link>
            ) : (
              <span className="font-semibold text-foreground">{b.companyName}</span>
            )}
            <span className="text-zinc-500 dark:text-zinc-400">{groupOf(b.group).label}</span>
          </p>
          <button onClick={onToggle} aria-expanded={open} className="mt-0.5 cursor-pointer break-words text-left text-base text-foreground hover:underline">
            {b.name}
          </button>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{facts.join(" · ")}</p>
          <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
            Added {formatDate(b.addedAt)}
            {b.activeAt.slice(0, 10) > b.addedAt.slice(0, 10) && ` · Updated ${formatDate(b.activeAt)}`}
            {b.alsoListed.length > 0 && ` · Logged ${b.alsoListed.length + 1} times in Attio`}
          </p>
          {next && <p className="mt-1 text-sm text-foreground">{next}</p>}
        </div>
        <div className="col-start-2 mt-2 text-sm sm:col-start-3 sm:mt-0 sm:text-right">
          <p className="font-semibold tabular-nums text-foreground">{priceText(b)}</p>
          <p className="text-zinc-600 dark:text-zinc-400">{b.vsMarket === null ? (b.marketPps ? `Market ${formatPps(b.marketPps)}` : "No recent market price") : marketText(b.vsMarket)}</p>
          <button onClick={onToggle} className="mt-1 cursor-pointer font-medium text-foreground underline underline-offset-4">
            {open ? "Close" : "See why"}
          </button>
        </div>
      </div>
      {open && <Detail block={b} buyers={buyers} />}
    </li>
  );
}

export function DealDeskView() {
  const [data, setData] = useState<DealDeskData | null>(null);
  const [failed, setFailed] = useState(false);
  const [pickedGroup, setGroup] = useState<DeskGroup | null>(null);
  const asked = useSearchParams().get("q") ?? ""; // ?q= comes from the Investors tab
  const [search, setSearch] = useState(asked);
  const results = useRef<HTMLDivElement>(null);
  const loaded = data !== null;
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState<{ id: string } | null>(null); // the block clicked in the chart
  useEffect(() => {
    if (picked) document.getElementById(`block-${picked.id}`)?.scrollIntoView({ behavior: "smooth" });
  }, [picked]);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch("/api/deal-desk", { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setData(await res.json());
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    };
    load();
    // A page left open follows Attio too: blocks deleted there disappear here.
    const refresh = () => {
      if (document.visibilityState === "visible") load();
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  // Coming for one company: straight to its blocks, below the chart.
  useEffect(() => {
    if (loaded && asked) results.current?.scrollIntoView();
  }, [loaded, asked]);

  const query = search.trim().toLowerCase();
  const found = useMemo(() => (data?.blocks ?? []).filter((b) => !query || `${b.companyName} ${b.name} ${b.contacts.join(" ")} ${b.alsoListed.join(" ")}`.toLowerCase().includes(query)), [data, query]);

  if (failed && !data) return <p className="px-6 py-16 text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">The blocks could not be loaded from Attio. Try again in a minute.</p>;
  if (!data) return <p className="px-6 py-16 text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Scoring the blocks from Attio…</p>;
  if (!data.configured) return <p className="px-6 py-16 text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">This tab needs the Attio key.</p>;

  // Until someone picks a group: the best one that has anything to show.
  const group = pickedGroup ?? (["priority", "consider", "info", "pass", "closed"] as const).find((g) => found.some((b) => b.group === g)) ?? "priority";
  const inGroup = found.filter((b) => b.group === group);
  const pick = (b: DeskBlock) => {
    setGroup(b.group);
    setSearch(b.companyName);
    setLimit(Infinity); // so the block is on screen wherever it ranks
    setOpen(b.id);
    setPicked({ id: b.id });
  };
  return (
    <div className="space-y-8 px-6 py-8 sm:px-10 lg:px-16">
      <div>
        <h1 className="font-heading text-3xl font-semibold tracking-tight text-foreground">Deal Desk</h1>
        <p className="mt-2 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">
          Blocks added or updated in Attio in the last 30 days, scored out of 100: price against the market (30), buyers we know (25), structure and fees (20), how complete the details are (15) and how fresh it is (10).
          Structure and fees are read from the notes, so check them before you call.
        </p>
      </div>
      <PriceMap blocks={data.blocks} buyers={data.buyers} onPick={pick} />
      <div ref={results} className="scroll-mt-36">
        <div className="flex flex-wrap items-center gap-3">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                setGroup(g.id);
                setLimit(PAGE);
              }}
              aria-pressed={group === g.id}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${
                group === g.id
                  ? "border-foreground bg-foreground text-background"
                  : "border-zinc-300 text-zinc-600 hover:border-zinc-500 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
              }`}
            >
              {g.label} {found.filter((b) => b.group === g.id).length}
            </button>
          ))}
          <div className="w-full sm:ml-auto sm:w-72">
            <SearchInput
              value={search}
              onChange={(value) => {
                setSearch(value);
                setLimit(PAGE);
              }}
              placeholder="Search company, block or contact"
            />
          </div>
        </div>
        <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">{groupOf(group).why}</p>
        {inGroup.length ? (
          <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
            {inGroup.slice(0, limit).map((b) => (
              <BlockRow key={b.id} block={b} buyers={data.buyers[b.companyKey] ?? []} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} />
            ))}
          </ul>
        ) : (
          <p className="py-10 text-sm text-zinc-500 dark:text-zinc-400">{query ? "Nothing in this group matches the search. Try another group." : "No blocks here."}</p>
        )}
        {inGroup.length > limit && (
          <button onClick={() => setLimit(limit + PAGE)} className="mt-4 cursor-pointer rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium text-foreground hover:border-zinc-500 dark:border-zinc-700">
            Show {Math.min(PAGE, inGroup.length - limit)} more
          </button>
        )}
      </div>
    </div>
  );
}
