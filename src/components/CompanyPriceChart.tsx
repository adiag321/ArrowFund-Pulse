"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChartKey } from "@/components/ChartKey";
import type { FundingRound } from "@/types/companyDetail";
import { buildPricePoints, valueAt, formatPrice, type PricePoint } from "@/lib/pricing";

const RANGES = [
  { id: "90D", label: "90D", days: 90 },
  { id: "1Y", label: "1Y", days: 365 },
  { id: "3Y", label: "3Y", days: 365 * 3 },
  { id: "All", label: "All", days: Infinity },
] as const;

type RangeId = (typeof RANGES)[number]["id"];

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function CompanyPriceChart({
  fundingRounds,
  consensusValuationUsd,
  consensusAsOf,
}: {
  fundingRounds: FundingRound[];
  consensusValuationUsd: number | null; // null = funding rounds only
  consensusAsOf: string;
}) {
  const [range, setRange] = useState<RangeId>("All");
  const [hoverX, setHoverX] = useState<number | null>(null);

  const allPoints: PricePoint[] = useMemo(
    () => buildPricePoints(fundingRounds, consensusValuationUsd, consensusAsOf),
    [fundingRounds, consensusValuationUsd, consensusAsOf]
  );

  const today = allPoints[allPoints.length - 1].date;

  const visiblePoints = useMemo(() => {
    const rangeConfig = RANGES.find((r) => r.id === range)!;
    const windowStart = rangeConfig.days === Infinity ? allPoints[0].date : today - rangeConfig.days * 24 * 60 * 60 * 1000;
    const startDate = Math.max(windowStart, allPoints[0].date);

    const inWindow = allPoints.filter((p) => p.date >= startDate && p.date <= today);
    const needsBoundary = inWindow.length === 0 || inWindow[0].date > startDate;
    const boundaryPoint: PricePoint | null = needsBoundary
      ? { date: startDate, price: valueAt(allPoints, startDate), label: "", isConsensus: false }
      : null;

    return boundaryPoint ? [boundaryPoint, ...inWindow] : inWindow;
  }, [allPoints, range, today]);

  // Drawn at its real width, so the text keeps its size on a phone.
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!wrap.current) return;
    const watch = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))));
    watch.observe(wrap.current);
    return () => watch.disconnect();
  }, []);
  const height = Math.min(320, Math.max(220, Math.round(width * 0.34)));
  const padding = { top: 16, right: 16, bottom: 28, left: 56 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const minDate = visiblePoints[0]?.date ?? today;
  const maxDate = visiblePoints[visiblePoints.length - 1]?.date ?? today;
  const minPrice = Math.min(...visiblePoints.map((p) => p.price));
  const maxPrice = Math.max(...visiblePoints.map((p) => p.price));
  const priceSpan = maxPrice - minPrice || 1;

  const xScale = (date: number) =>
    padding.left + (maxDate === minDate ? 0 : ((date - minDate) / (maxDate - minDate)) * plotWidth);
  const yScale = (price: number) => padding.top + plotHeight - ((price - minPrice) / priceSpan) * plotHeight;

  const linePath = visiblePoints.map((p, i) => `${i === 0 ? "M" : "L"} ${xScale(p.date)} ${yScale(p.price)}`).join(" ");

  const hoverPoint =
    hoverX === null
      ? null
      : visiblePoints.reduce((closest, p) => {
          const px = xScale(p.date);
          const closestPx = xScale(closest.date);
          return Math.abs(px - hoverX) < Math.abs(closestPx - hoverX) ? p : closest;
        }, visiblePoints[0]);

  const yTicks = [minPrice, minPrice + priceSpan / 2, maxPrice];

  return (
    <div ref={wrap}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-heading text-sm font-bold uppercase tracking-wide text-foreground">Implied price per share (est.)</h3>
        <div className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r.id}
              onClick={() => setRange(r.id)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                range === r.id
                  ? "border-foreground bg-foreground text-background"
                  : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <ChartKey
        items={[
          { label: "Price per share (est.)", color: "var(--accent)", shape: "line" },
          { label: "Funding round", color: "var(--accent)", shape: "dot" },
          ...(allPoints.some((p) => p.isConsensus) ? [{ label: "Latest valuation", color: "var(--accent)", shape: "hollow" } as const] : []),
        ]}
      />

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full touch-pan-y touch-pinch-zoom"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - rect.left) / rect.width) * width;
          setHoverX(x);
        }}
        onMouseLeave={() => setHoverX(null)}
        onTouchStart={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = ((e.touches[0].clientX - rect.left) / rect.width) * width;
          setHoverX(x);
        }}
        onTouchMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = ((e.touches[0].clientX - rect.left) / rect.width) * width;
          setHoverX(x);
        }}
        onTouchEnd={() => setHoverX(null)}
      >
        {yTicks.map((price, i) => (
          <g key={i}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={yScale(price)}
              y2={yScale(price)}
              className="stroke-zinc-200 dark:stroke-zinc-800"
              strokeWidth={1}
            />
            <text
              x={padding.left - 8}
              y={yScale(price)}
              textAnchor="end"
              dominantBaseline="middle"
              className="fill-zinc-500 text-[11px] dark:fill-zinc-400"
            >
              {formatPrice(price)}
            </text>
          </g>
        ))}

        <path d={linePath} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

        {visiblePoints
          .filter((p) => p.label)
          .map((p) => (
            <circle
              key={p.date}
              cx={xScale(p.date)}
              cy={yScale(p.price)}
              r={p.isConsensus ? 5 : 4}
              fill={p.isConsensus ? "var(--background)" : "var(--accent)"}
              stroke="var(--accent)"
              strokeWidth={2}
            />
          ))}

        {hoverPoint && (
          <>
            <line
              x1={xScale(hoverPoint.date)}
              x2={xScale(hoverPoint.date)}
              y1={padding.top}
              y2={height - padding.bottom}
              className="stroke-zinc-300 dark:stroke-zinc-700"
              strokeWidth={1}
            />
            <circle
              cx={xScale(hoverPoint.date)}
              cy={yScale(hoverPoint.price)}
              r={5}
              fill="var(--accent)"
              stroke="var(--background)"
              strokeWidth={2}
            />
          </>
        )}

        <text x={padding.left} y={height - 8} className="fill-zinc-500 text-[11px] dark:fill-zinc-400">
          {formatDate(minDate)}
        </text>
        <text x={width - padding.right} y={height - 8} textAnchor="end" className="fill-zinc-500 text-[11px] dark:fill-zinc-400">
          {formatDate(maxDate)}
        </text>
      </svg>

      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {hoverPoint ? (
          <>
            <span className="font-semibold text-foreground">{formatPrice(hoverPoint.price)} (implied)</span> on{" "}
            {formatDate(hoverPoint.date)}
            {hoverPoint.label ? ` — ${hoverPoint.label}` : ""}
            {hoverPoint.source === "auto-detected" && (
              <span className="ml-1.5 rounded-full border border-zinc-300 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                Auto-detected
              </span>
            )}
          </>
        ) : (
          <>&nbsp;</>
        )}
      </p>
    </div>
  );
}
