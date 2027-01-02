"use client";

import { useEffect, useId, useMemo, useState } from "react";
import type { ClarityPricePoint } from "@/types/clarity";
import type { Block } from "@/types/block";
import { formatPct, formatPps } from "@/lib/clarity";

export const BLOCK_STATUS_COLORS: Record<string, string> = {
  Available: "#2563eb",
  Reserved: "#d97706",
  Sold: "#7c3aed",
  Withdrawn: "#71717a",
};
export const blockColor = (status: string | null) => BLOCK_STATUS_COLORS[status ?? ""] ?? "#0891b2";

const DOT_R = 3;
const DOT_HIT_R = 8; // invisible hover area, so small dots stay easy to point at
export const NO_PRICE_COLOR = "#a1a1aa";
const NO_PRICE_ROW = 26; // height of the row under the plot for blocks with no price
const NO_BLOCKS: Block[] = [];
const MAX_CHANGE = 20; // +2,000%

const DAY = 24 * 60 * 60 * 1000;
const RANGES = [
  { id: "6M", days: 182 },
  { id: "1Y", days: 365 },
  { id: "3Y", days: 365 * 3 },
  { id: "All", days: Infinity },
] as const;
type RangeId = (typeof RANGES)[number]["id"];

const HEIGHT = 300;
const PAD = { top: 20, right: 20, bottom: 32, left: 64 };

type Point = { t: number; price: number };

// "Nice" tick values (1/2/5 × 10^n steps) so the y-axis reads $40, $60, $80 instead of $41.37.
function niceTicks(min: number, max: number, target = 5): number[] {
  if (min === max) {
    const pad = Math.max(Math.abs(min) * 0.05, 0.5);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / (target - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

// Month-aligned x ticks, spaced so at most ~maxTicks labels fit the width.
function timeTicks(start: number, end: number, maxTicks: number): { t: number; label: string }[] {
  const spanMonths = (end - start) / (30.44 * DAY);
  const step = [1, 2, 3, 6, 12, 24].find((s) => spanMonths / s <= maxTicks) ?? 24;
  const d = new Date(start);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth() + 1; // first month boundary after start
  if (step >= 12) {
    y += m > 1 ? 1 : 0;
    m = 1;
  } else {
    m = Math.ceil(m / step) * step;
  }
  const ticks: { t: number; label: string }[] = [];
  for (;;) {
    while (m >= 12) {
      m -= 12;
      y += 1;
    }
    const t = Date.UTC(y, m, 1);
    if (t > end) break;
    if (t >= start) {
      const label =
        step >= 12
          ? String(y)
          : new Date(t).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(" ", " '");
      ticks.push({ t, label });
    }
    m += step;
  }
  return ticks;
}

function formatAxisPrice(v: number, ticks: number[]): string {
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : v;
  const decimals = step < 1 ? 2 : step < 10 && v % 1 !== 0 ? 1 : 0;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

function formatDay(t: number): string {
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function PriceHistoryChart({
  history,
  companyName,
  blocks = NO_BLOCKS,
  selectedIds = [],
  onShowBlocks,
  onLeaveBlocks,
  chartKey,
  title = "Implied price per share (est.)",
}: {
  history: ClarityPricePoint[];
  companyName: string;
  blocks?: Block[]; // drawn as dots; those with no pps go in a "No price" row under the plot
  selectedIds?: string[];
  onShowBlocks?: (ids: string[], anchor: Element) => void; // cursor, tap or keyboard focus on a dot
  onLeaveBlocks?: () => void;
  title?: string; // heading when there is a price line
  chartKey?: React.ReactNode; // what the line and dots mean, shown above the plot
}) {
  const gradientId = useId();
  // State, not a ref: the plot can appear later (once blocks load), and must be measured then.
  const [wrap, setWrap] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(720);
  const [range, setRange] = useState<RangeId>("All");
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  useEffect(() => {
    if (!wrap) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [wrap]);

  const all: Point[] = useMemo(
    () => history.map((p) => ({ t: new Date(p.date).getTime(), price: p.price })),
    [history]
  );
  const allDots = useMemo(
    () => blocks.map((b) => ({ id: b.id, name: b.name, status: b.status, estimated: b.ppsBasis !== null, t: new Date(b.date).getTime(), price: b.pps })),
    [blocks]
  );
  const allTimes = [...all, ...allDots].map((p) => p.t);
  const first = allTimes.length ? Math.min(...allTimes) : 0;
  const last = allTimes.length ? Math.max(...allTimes) : 0;

  // Only offer ranges shorter than the history we actually have (plus "All").
  const ranges = RANGES.filter((r) => r.days === Infinity || r.days * DAY < last - first);

  const points = useMemo(() => {
    const cfg = RANGES.find((r) => r.id === range)!;
    if (cfg.days === Infinity) return all;
    const from = last - cfg.days * DAY;
    return all.filter((p) => p.t >= from);
  }, [all, range, last]);
  const rangeDays = RANGES.find((r) => r.id === range)!.days;
  const dots = rangeDays === Infinity ? allDots : allDots.filter((d) => d.t >= last - rangeDays * DAY);

  if (points.length === 0 && dots.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-zinc-500 dark:text-zinc-400">
        No price history available for {companyName}.
      </div>
    );
  }

  const plotW = width - PAD.left - PAD.right;
  const prices = [...points, ...dots].flatMap((p) => (p.price === null ? [] : [p.price]));
  const noPriceRow = dots.some((d) => d.price === null) ? NO_PRICE_ROW : 0;
  const plotH = prices.length > 0 ? HEIGHT - PAD.top - PAD.bottom : 0; // nothing to plot: just the row
  const height = PAD.top + plotH + noPriceRow + PAD.bottom;
  const axisY = PAD.top + plotH + noPriceRow;
  const times = [...points, ...dots].map((p) => p.t);
  const tMin = Math.min(...times);
  const tMax = Math.max(...times);
  const yTicks = prices.length > 0 ? niceTicks(Math.min(...prices), Math.max(...prices)) : [];
  const yMin = yTicks[0] ?? 0;
  const yMax = yTicks[yTicks.length - 1] ?? 0;

  const x = (t: number) => PAD.left + (tMax === tMin ? plotW / 2 : ((t - tMin) / (tMax - tMin)) * plotW);
  const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

  const dotY = (d: { price: number | null }) => (d.price === null ? PAD.top + plotH + noPriceRow / 2 : y(d.price));

  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.price).toFixed(1)}`).join("");
  const lineStart = points[0]?.t ?? tMin;
  const lineEnd = points[points.length - 1]?.t ?? tMax;
  const area = points.length
    ? `${line}L${x(lineEnd).toFixed(1)},${PAD.top + plotH}L${x(lineStart).toFixed(1)},${PAD.top + plotH}Z`
    : "";
  const xTicks = timeTicks(tMin, tMax, Math.max(2, Math.floor(plotW / 90)));

  const startPrice = points[0]?.price ?? 0;
  const endPrice = points[points.length - 1]?.price ?? 0;
  const change = startPrice ? endPrice / startPrice - 1 : 0;
  const up = change >= 0;
  const showChange = change < MAX_CHANGE;

  const hover = hoverIndex !== null ? points[hoverIndex] : null;

  // Dots drawn on top of each other open together, so none is unreachable.
  function showDot(target: (typeof dots)[number], anchor: Element) {
    setHoverIndex(null);
    const near = dots.filter((d) => Math.hypot(x(d.t) - x(target.t), dotY(d) - dotY(target)) <= DOT_HIT_R);
    onShowBlocks?.([target.id, ...near.filter((d) => d.id !== target.id).map((d) => d.id)], anchor);
  }

  function onMove(clientX: number, rect: DOMRect) {
    if (points.length === 0) return;
    const px = ((clientX - rect.left) / rect.width) * width;
    const t = tMin + ((px - PAD.left) / plotW) * (tMax - tMin);
    let best = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
    }
    setHoverIndex(best);
  }

  // Tooltip box, flipped to the left of the crosshair near the right edge.
  const TIP_W = 150;
  const tipX = hover ? (x(hover.t) + 12 + TIP_W > width - PAD.right ? x(hover.t) - 12 - TIP_W : x(hover.t) + 12) : 0;
  const hoverChange = hover && startPrice ? hover.price / startPrice - 1 : 0;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-heading text-sm font-bold uppercase tracking-wide text-foreground">
            {points.length > 0 ? title : prices.length > 0 ? "Block prices per share" : "Blocks (no price stated)"}
          </h3>
          {points.length > 0 && <p className="mt-1 flex flex-wrap items-baseline gap-2">
            <span className="font-heading text-2xl font-bold text-foreground">{formatPps(endPrice)}</span>
{/* Some histories start with a placeholder such as $1, so a huge change means nothing. */}
            {showChange && <span
              className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
                up
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                  : "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400"
              }`}
            >
              {formatPct(change)}
            </span>}
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {formatDay(lineStart)} – {formatDay(lineEnd)}
            </span>
          </p>}
        </div>
        <div className="flex gap-1">
          {ranges.map((r) => (
            <button
              key={r.id}
              onClick={() => {
                setRange(r.id);
                setHoverIndex(null);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                range === r.id
                  ? "border-foreground bg-foreground text-background"
                  : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
              }`}
            >
              {r.id}
            </button>
          ))}
        </div>
      </div>

      {chartKey}
      <div ref={setWrap} className="w-full min-w-0 overflow-hidden">
        {/* viewBox + width 100%: scales to the container even before the first measurement,
            then the ResizeObserver re-lays it out at the real width so text stays crisp. */}
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          className="block h-auto touch-pan-y touch-pinch-zoom select-none"
          onMouseMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
          onMouseLeave={() => setHoverIndex(null)}
          onTouchStart={(e) => onMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect())}
          onTouchMove={(e) => onMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect())}
          onTouchEnd={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
            </linearGradient>
          </defs>

          {yTicks.map((v) => (
            <g key={v}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(v)}
                y2={y(v)}
                className="stroke-zinc-200 dark:stroke-zinc-800"
                strokeDasharray={v === yMin ? undefined : "3 4"}
              />
              <text
                x={PAD.left - 10}
                y={y(v)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-zinc-500 font-mono text-[11px] dark:fill-zinc-400"
              >
                {formatAxisPrice(v, yTicks)}
              </text>
            </g>
          ))}

          {xTicks.map(({ t, label }) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={axisY} y2={axisY + 4} className="stroke-zinc-300 dark:stroke-zinc-700" />
              <text
                x={x(t)}
                y={height - 10}
                textAnchor="middle"
                className="fill-zinc-500 text-[11px] dark:fill-zinc-400"
              >
                {label}
              </text>
            </g>
          ))}

          {noPriceRow > 0 && (
            <>
              <line x1={PAD.left} x2={width - PAD.right} y1={axisY} y2={axisY} className="stroke-zinc-200 dark:stroke-zinc-800" />
              <text
                x={PAD.left - 10}
                y={axisY - noPriceRow / 2}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-zinc-500 text-[11px] dark:fill-zinc-400"
              >
                No price
              </text>
            </>
          )}

          <path d={area} fill={`url(#${gradientId})`} />
          <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

          {!hover && points.length > 0 && (
            <circle cx={x(lineEnd)} cy={y(endPrice)} r={4} fill="var(--accent)" stroke="var(--background)" strokeWidth={2} />
          )}

          {hover && (
            <g pointerEvents="none">
              <line
                x1={x(hover.t)}
                x2={x(hover.t)}
                y1={PAD.top}
                y2={PAD.top + plotH}
                className="stroke-zinc-400 dark:stroke-zinc-600"
                strokeDasharray="3 3"
              />
              <circle cx={x(hover.t)} cy={y(hover.price)} r={5} fill="var(--accent)" stroke="var(--background)" strokeWidth={2} />
              <foreignObject x={tipX} y={PAD.top} width={TIP_W} height={64}>
                <div className="rounded-lg border border-zinc-200 bg-background/95 px-3 py-2 shadow-sm dark:border-zinc-700">
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{formatDay(hover.t)}</p>
                  <p className="font-heading text-sm font-bold text-foreground">
                    {formatPps(hover.price)}{" "}
                    {hoverChange < MAX_CHANGE && <span
                      className={`font-mono text-[11px] font-semibold ${
                        hoverChange >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {formatPct(hoverChange)}
                    </span>}
                  </p>
                </div>
              </foreignObject>
            </g>
          )}

          {dots.map((d) => (
            <circle
              key={d.id}
              cx={x(d.t)}
              cy={dotY(d)}
              r={selectedIds.includes(d.id) ? DOT_R + 1.5 : DOT_R}
              fill={d.price === null ? NO_PRICE_COLOR : d.estimated ? "var(--background)" : blockColor(d.status)}
              stroke={d.estimated ? blockColor(d.status) : "var(--background)"}
              strokeWidth={d.estimated ? 1.5 : 1}
              pointerEvents="none"
            />
          ))}
          {dots.map((d) => (
            <circle
              key={d.id}
              cx={x(d.t)}
              cy={dotY(d)}
              r={DOT_HIT_R}
              fill="transparent"
              className="cursor-pointer stroke-transparent outline-none focus-visible:stroke-foreground pointer-coarse:stroke-[10px]" // a fingertip needs a wider area
              role="button"
              tabIndex={0}
              aria-label={`${d.name}, ${
                d.price === null ? "no price stated" : `${d.estimated ? "about " : ""}${formatPps(d.price)} per share`
              }, ${formatDay(d.t)}`}
              onMouseEnter={(e) => showDot(d, e.currentTarget)}
              onMouseMove={(e) => e.stopPropagation()} // keep the price-line tooltip out of the way
              onMouseLeave={onLeaveBlocks}
              onClick={(e) => showDot(d, e.currentTarget)}
              onFocus={(e) => showDot(d, e.currentTarget)}
              onBlur={onLeaveBlocks}
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
