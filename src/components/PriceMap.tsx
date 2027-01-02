"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatDate } from "@/lib/pricing";
import type { DealDeskData, DeskBlock, DeskGroup, PriceCall } from "@/types/dealDesk";

export const GROUPS: { id: DeskGroup; label: string; why: string; dot: string }[] = [
  { id: "priority", label: "Priority", why: "High score, and the price, fees and structure are known. Start here.", dot: "bg-[#ff4d23]" },
  { id: "consider", label: "Worth a look", why: "The key facts are known, but the score is lower: often a higher price or fewer buyers.", dot: "bg-[#2563eb]" },
  { id: "info", label: "Needs information", why: "Could be good, but something is missing or looks off. Each one says what to ask or check.", dot: "border-2 border-zinc-500 bg-background" },
  { id: "pass", label: "Pass", why: "Too expensive, no buyers, or the company is now public. Each one says why.", dot: "bg-zinc-300 dark:bg-zinc-700" },
  { id: "closed", label: "Closed", why: "Sold, reserved or withdrawn.", dot: "bg-zinc-300 dark:bg-zinc-700" },
];
export const groupOf = (id: DeskGroup) => GROUPS.find((g) => g.id === id)!;
const rank = (g: DeskGroup) => GROUPS.findIndex((x) => x.id === g);

// Not imported from lib/clarity.ts: that would load every company's price history on this page.
export const formatPps = (price: number) => `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const against = (v: number, what: string) => (v >= 2 ? `${(1 + v).toFixed(1)}x ${what}` : Math.abs(v) < 0.005 ? `At ${what}` : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? "below" : "above"} ${what}`);
export const CALLS: Record<PriceCall, string> = { good: "Good price", close: "Close to the going price", check: "Check the price first", expensive: "Too expensive", none: "Nothing recent to compare with" };
const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
export const rangeText = (r: { low: number; high: number }) => `Price unclear: sites say ${formatPps(r.low)} to ${formatPps(r.high)}`;
/** What a share really costs: with the upfront fee when we know it. */
export const costText = (b: DeskBlock) => `${priceText({ ...b, pps: b.costPps })}${b.pps !== null && b.costPps !== null && b.costPps > b.pps * 1.0005 ? " with fees" : ""}`;
/** What we know about the price, side by side: nothing is mixed into one number. */
export function priceFacts(b: DeskBlock): string {
  const facts = [
    b.marketRange ? rangeText(b.marketRange) : b.vsMarket !== null && against(b.vsMarket, "market"),
    b.vsRound !== null && b.roundCounts && against(b.vsRound, "the newest round"),
    b.offer && (b.offer.rank === 1 ? `cheapest of ${b.offer.of}` : `${ordinal(b.offer.rank)} cheapest of ${b.offer.of}`),
  ].filter(Boolean);
  return facts.join(" · ");
}
export const diffText = (d: number | null) => (d === null ? "–" : Math.abs(d) < 0.005 ? "same" : d >= 2 ? `${(1 + d).toFixed(1)}x` : `${d > 0 ? "+" : "−"}${Math.round(Math.abs(d) * 100)}%`);
export const priceText = (b: DeskBlock) => (b.pps === null ? "No price" : `${b.ppsBasis ? "~" : ""}${formatPps(b.pps)}`);

type Mode = "market" | "round";
const MODES: Record<Mode, { label: string; centre: string; what: string; the: string }> = {
  market: { label: "Market price", centre: "Market price", what: "market", the: "the market price" },
  round: { label: "Newest round", centre: "Newest round", what: "the newest round", the: "the newest round" },
};
const valueOf = (b: DeskBlock, mode: Mode) => (mode === "market" ? b.vsMarket : b.vsRound);

// Lanes: the site's industries put together, so a lane is never one company.
const LANES: [string, string[]][] = [
  ["AI and data", ["Artificial Intelligence", "Data and Analytics"]],
  ["Chips and robots", ["Hardware", "Manufacturing", "Consumer Electronics"]],
  ["Defense and space", ["Government and Military", "Space"]],
  ["Finance and crypto", ["Financial Services", "Blockchain and Crypto"]],
  ["Software", ["Software", "Privacy and Security", "Administrative Services", "Apps", "Internet Services"]],
  ["Health and biotech", ["Biotechnology", "Health Care"]],
];
const OTHER = "Other industries";
const laneOf = (sector: string | undefined) => LANES.find(([, sectors]) => sectors.includes(sector ?? ""))?.[0] ?? OTHER;

/** Half the price on the left edge, double on the right, the same price in the middle. In percent of the width. */
const at = (v: number) => (Math.max(-1, Math.min(1, Math.log2(1 + v))) + 1) * 50;
const TICKS = [-0.25, 0.5];
const LANE_PAD = 8; // air in a lane, in pixels
const ROOMY = "(width >= 64rem) and (height >= 40rem)"; // the same as `roomy:` in globals.css
const CARD = 320; // width of the card, in pixels (w-80)
const ROW = "roomy:grid roomy:grid-cols-[7.5rem_minmax(0,1fr)] roomy:gap-x-4";
const LANE_NAME = "pt-2 text-xs font-medium text-zinc-500 dark:text-zinc-400";
const radius = (blocks: number) => Math.min(8, 4 + Math.sqrt(blocks));

type Company = { key: string; id: string | null; name: string; blocks: DeskBlock[]; best: DeskBlock; value: number | null };
type Card = { key: string; style: React.CSSProperties };
type Spot = Company & { x: number; line: number; left: boolean };

/** Names side by side where they fit, right or left of their dot, else on the next line. */
function place(list: Company[], width: number): { spots: Spot[]; lines: number } {
  // Which side to try first changes how many lines it takes: keep the shortest.
  const tries = [() => false, (x: number) => x < width / 2, (_: number, n: number) => n % 2 === 0].map((leftFirst) => placeOnce(list, width, leftFirst));
  return tries.reduce((a, b) => (b.lines < a.lines ? b : a));
}

function placeOnce(list: Company[], width: number, leftFirst: (x: number, n: number) => boolean): { spots: Spot[]; lines: number } {
  const taken: [number, number][][] = [];
  const spots = [...list]
    .sort((a, b) => a.value! - b.value!)
    .map((c, n) => {
      const x = (at(c.value!) / 100) * width;
      const r = radius(c.blocks.length);
      const text = c.name.length * 7.8 + 16;
      const right: [number, number] = [x - r - 3, x + r + text];
      const left: [number, number] = [x - r - text, x + r + 3];
      const sides = [
        { left: false, span: right, fits: right[1] <= width },
        { left: true, span: left, fits: left[0] >= 0 },
      ].filter((s) => s.fits);
      if (leftFirst(x, n)) sides.reverse();
      if (!sides.length) sides.push({ left: x > width / 2, span: [0, width], fits: true });
      const free = (row: [number, number][], [from, to]: [number, number]) => row.every(([a, b]) => to < a || from > b);
      for (let line = 0; ; line++) {
        taken[line] ??= [];
        const side = sides.find((s) => free(taken[line], s.span));
        if (!side) continue;
        taken[line].push(side.span);
        return { ...c, x, line, left: side.left };
      }
    });
  return { spots, lines: taken.length };
}

const Lines = () => (
  <>
    {TICKS.map((v) => (
      <span key={v} className="pointer-events-none absolute inset-y-0 w-px bg-zinc-100 dark:bg-zinc-900" style={{ left: `${at(v)}%` }} />
    ))}
    <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-zinc-400 dark:bg-zinc-600" />
  </>
);

/** Among the sellers of the same company. */
export function offerText({ offer: o }: DeskBlock): string | null {
  if (!o) return null;
  const place = o.rank === 1 ? "the lowest price" : `${Math.round(o.overCheapest * 100)}% above the lowest price`;
  return o.best ? `Best of ${o.of} offers: ${place}${o.rank === 1 ? "" : ", but the strongest block overall"}` : `${o.rank === 1 ? "Lowest price" : `Number ${o.rank} on price`} of ${o.of} offers${o.rank === 1 ? "" : `, ${place}`}`;
}

/** Every price this block was held against. */
export function PriceCheckList({ block: b }: { block: DeskBlock }) {
  const check = b.priceCheck;
  if (!check) return null;
  return (
    <div>
      <p className="text-sm font-medium text-foreground">{check.verdict}</p>
      <ul className="mt-1 space-y-0.5 text-sm text-zinc-600 dark:text-zinc-400">
        {check.refs.map((r) => (
          <li key={r.name} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0">
              {r.url ? (
                <a href={r.url} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-accent">
                  {r.name}
                </a>
              ) : (
                r.name
              )}{" "}
              <span className="tabular-nums text-foreground">{r.what}</span>
              {r.date && <span className="whitespace-nowrap">, {formatDate(r.date)}</span>}
            </span>
            {r.diff !== null && <span className="shrink-0 tabular-nums text-foreground">{diffText(r.diff)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One block in the card; a click opens the short version right there. */
/** What pointing at a company shows: its best block in a few lines. */
function CompanyCard({ company: c, buyers }: { company: Company; buyers: number }) {
  const b = [...c.blocks].sort((x, y) => Number(y.offer?.best ?? false) - Number(x.offer?.best ?? false))[0];
  const noPrice = b.pps === null && b.valuationUsd === null;
  return (
    <>
      <span className="block font-heading text-lg font-semibold text-foreground">{c.name}</span>
      <span className="block text-sm text-zinc-600 dark:text-zinc-400">
        {c.blocks.length} {c.blocks.length === 1 ? "block" : "blocks"}, {buyers} possible {buyers === 1 ? "buyer" : "buyers"}
      </span>
      <span className="mt-2 block text-sm font-medium text-foreground">
        {c.blocks.length > 1 && (b.offer?.best ? "Best one: " : "Top one: ")}
        {noPrice ? "no price given" : `${costText(b)}, ${CALLS[b.call].toLowerCase()}`}
      </span>
      {priceFacts(b) && <span className="block text-sm text-zinc-600 dark:text-zinc-400">{priceFacts(b)}</span>}
      <span className="mt-2 block text-sm font-medium text-accent">Click for score, buyers and details</span>
    </>
  );
}

/**
 * Every company with a recent block in one picture: cheaper than the market (or the newest round) on the left, more expensive on the right.
 * On a computer it fits the screen and pointing at a company shows a small card. A click opens the company below the picture (CompanyBlocks.tsx).
 */
export function PriceMap({ data, onOpen }: { data: DealDeskData; onOpen: (companyKey: string) => void }) {
  const [mode, setMode] = useState<Mode>("market");
  const [card, setCard] = useState<Card | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [shown, setShown] = useState<DeskGroup[]>(["priority", "consider", "info"]); // passes only when asked for, so the picture stays easy to read
  const section = useRef<HTMLElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  const lanesBox = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; room: number | null }>({ width: 700, room: null });
  useEffect(() => {
    const measure = () => {
      if (!section.current || !plot.current || !lanesBox.current) return;
      const roomy = window.matchMedia(ROOMY).matches;
      // What the screen leaves for the lanes: its height without the site's header and everything else in this section.
      const top = section.current.getBoundingClientRect().top + window.scrollY;
      const others = section.current.offsetHeight - lanesBox.current.offsetHeight;
      const next = { width: plot.current.clientWidth, room: roomy ? window.innerHeight - top - others - 16 : null };
      setSize((old) => (old.width === next.width && old.room === next.room ? old : next));
    };
    const watch = new ResizeObserver(measure);
    for (const el of [section.current, plot.current]) if (el) watch.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  /** Next to the name, on the side with more room, and growing towards the middle of the screen so it is never cut off. */
  const show = (key: string, el: HTMLElement) => {
    const box = section.current!.getBoundingClientRect();
    const name = el.getBoundingClientRect();
    const right = box.right - name.right >= CARD + 12 || box.right - name.right > name.left - box.left;
    const down = name.top + name.height / 2 < window.innerHeight / 2;
    setCard({
      key,
      style: {
        ...(right ? { left: Math.min(name.right - box.left + 10, box.width - CARD) } : { right: Math.min(box.right - name.left + 10, box.width - CARD) }),
        ...(down ? { top: name.top - box.top - 8, maxHeight: window.innerHeight - name.top - 8 } : { bottom: box.bottom - name.bottom - 8, maxHeight: name.bottom - 16 }),
      },
    });
  };
  // Pointing opens after a moment and closes after a moment, so there is time to move into the card.
  const later = (ms: number, run: () => void) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(run, ms);
  };
  const opens = (key: string) => ({
    onClick: () => open(key),
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      const el = e.currentTarget;
      if (e.pointerType === "mouse" && window.matchMedia(ROOMY).matches) later(120, () => show(key, el));
    },
    onPointerLeave: leave,
  });
  const open = (key: string) => {
    window.clearTimeout(timer.current);
    setCard(null);
    onOpen(key);
  };
  const leave = () => later(250, () => setCard(null));

  const { width, room } = size;
  const { companies, lanes, unplaced } = useMemo(() => {
    const byKey = new Map<string, DeskBlock[]>();
    for (const b of data.blocks) if (b.group !== "closed") byKey.set(b.companyKey, [...(byKey.get(b.companyKey) ?? []), b]);
    const companies: Company[] = [...byKey].map(([key, blocks]) => {
      const sorted = [...blocks].sort((a, b) => rank(a.group) - rank(b.group) || b.score - a.score);
      const best = sorted.find((b) => valueOf(b, mode) !== null) ?? sorted[0];
      return { key, id: best.companyId, name: best.companyName, blocks: sorted, best, value: valueOf(best, mode) };
    });
    companies.sort((a, b) => rank(a.best.group) - rank(b.best.group) || b.best.score - a.best.score);
    const visible = companies.filter((c) => shown.includes(c.best.group));
    const lanes = [...LANES.map(([name]) => name), OTHER]
      .map((name) => ({ name, ...place(visible.filter((c) => c.value !== null && laneOf(data.sectors[c.key]) === name), width) }))
      .filter((l) => l.spots.length > 0);
    return { companies, lanes, unplaced: visible.filter((c) => c.value === null) };
  }, [data, mode, width, shown]);

  const selected = companies.find((c) => c.key === card?.key);
  const noPrice = unplaced.filter((c) => c.blocks.every((b) => b.pps === null && b.valuationUsd === null));
  const unclear = mode === "market" ? unplaced.filter((c) => !noPrice.includes(c) && c.blocks.some((b) => b.marketRange)) : [];
  const rest = [
    { why: "No price given", list: noPrice },
    { why: "Price sites disagree", list: unclear },
    { why: mode === "round" ? "No round price" : "No market price", list: unplaced.filter((c) => !noPrice.includes(c) && !unclear.includes(c)) },
  ].filter((r) => r.list.length > 0);
  const nameStyle = (c: Company) => (c.key === selected?.key ? "font-semibold text-foreground underline underline-offset-4" : c.best.group === "pass" ? "text-zinc-500 dark:text-zinc-400" : "font-medium text-foreground");
  // Lines get as much air as the screen allows, never less than is readable.
  const lines = lanes.reduce((n, l) => n + l.lines, 0);
  const line = room === null ? 28 : Math.max(22, Math.min(36, Math.floor((room - lanes.length * (LANE_PAD + 1)) / Math.max(1, lines))));

  return (
    <section ref={section} className="relative">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h1 className="font-heading text-3xl font-semibold tracking-tight text-foreground">Deal Desk</h1>
          <div className="flex items-center gap-2">
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Compare with</span>
          <div className="inline-flex rounded-full border border-zinc-300 p-1 dark:border-zinc-700">
            {(Object.keys(MODES) as Mode[]).map((m) => (
              <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium ${mode === m ? "bg-foreground text-background" : "text-zinc-600 hover:text-foreground dark:text-zinc-400"}`}>
                {MODES[m].label}
              </button>
            ))}
          </div>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-zinc-600 dark:text-zinc-400">
          <p className="max-w-2xl">
            Each dot is a company, placed by its best block. Left of the line costs less than {MODES[mode].the}, right of it costs more. Click a company for its blocks, scores and buyers.
          </p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show or hide">
            {GROUPS.slice(0, 4).map((g) => {
              const on = shown.includes(g.id);
              return (
                <button
                  key={g.id}
                  onClick={() => setShown(on ? shown.filter((x) => x !== g.id) : [...shown, g.id])}
                  aria-pressed={on}
                  title={on ? "Click to hide" : "Click to show"}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs hover:border-zinc-500 ${on ? "border-zinc-300 font-medium text-foreground dark:border-zinc-700" : "border-dashed border-zinc-300 text-zinc-500 dark:border-zinc-700 dark:text-zinc-400"}`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${g.dot}`} aria-hidden />
                  {on ? g.label : `Show ${g.label.toLowerCase()}`} {companies.filter((c) => c.best.group === g.id).length}
                </button>
              );
            })}
          </div>
        </div>

        <div className={`mt-4 ${ROW}`}>
          <div ref={plot} className="relative h-6 text-xs whitespace-nowrap text-zinc-500 roomy:col-start-2 dark:text-zinc-400" aria-hidden>
            <span className="absolute left-0">Half or less</span>
            <span className="absolute hidden -translate-x-1/2 sm:inline" style={{ left: `${at(-0.25)}%` }}>25% below</span>
            <span className="absolute left-1/2 -translate-x-1/2 font-semibold text-foreground">{MODES[mode].centre}</span>
            <span className="absolute hidden -translate-x-1/2 sm:inline" style={{ left: `${at(0.5)}%` }}>50% above</span>
            <span className="absolute right-0">Double or more</span>
          </div>
        </div>
        <div ref={lanesBox}>
          {lanes.map((lane) => (
            <div key={lane.name} className={`border-t border-zinc-200 dark:border-zinc-800 ${ROW}`}>
              <h3 className={LANE_NAME}>{lane.name}</h3>
              <div className="relative" style={{ height: lane.lines * line + LANE_PAD }}>
                <Lines />
                {lane.spots.map((c) => {
                  const r = radius(c.blocks.length);
                  return (
                    <button
                      key={c.key}
                      {...opens(c.key)}
                      aria-label={`${c.name}: ${against(c.value!, MODES[mode].what)}, ${c.blocks.length} ${c.blocks.length === 1 ? "block" : "blocks"}`}
                      className={`absolute flex cursor-pointer items-center gap-1 whitespace-nowrap text-sm hover:underline ${c.left ? "flex-row-reverse" : ""}`}
                      style={{ height: line, top: c.line * line + LANE_PAD / 2, ...(c.left ? { right: width - c.x - r } : { left: c.x - r }) }}
                    >
                      <span className={`shrink-0 rounded-full ring-2 ring-background ${groupOf(c.best.group).dot}`} style={{ width: r * 2, height: r * 2 }} />
                      <span className={`bg-background/80 ${nameStyle(c)}`}>{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {rest.map(({ why, list }) => (
          <div key={why} className={`border-t border-zinc-200 dark:border-zinc-800 ${ROW}`}>
            <h3 className={LANE_NAME}>{why}</h3>
            <p className="flex flex-wrap gap-x-4 gap-y-1 py-1.5">
              {list.map((c) => (
                <button key={c.key} {...opens(c.key)} className={`cursor-pointer text-sm hover:underline ${nameStyle(c)}`}>
                  {c.name}
                </button>
              ))}
            </p>
          </div>
        ))}
      </div>
      {selected && card && (
        <button
          onClick={() => open(selected.key)}
          onPointerEnter={() => window.clearTimeout(timer.current)}
          onPointerLeave={leave}
          style={card.style}
          className="absolute z-40 w-80 cursor-pointer rounded-2xl border border-zinc-300 bg-background p-4 text-left shadow-2xl dark:border-zinc-700"
        >
          <CompanyCard company={selected} buyers={data.buyers[selected.key]?.length ?? 0} />
        </button>
      )}
    </section>
  );
}
