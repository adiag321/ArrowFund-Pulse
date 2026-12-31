"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { geoDistance, geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import type { InvestorPlace } from "@/types/investor";

const topology = world as unknown as Topology<{ countries: GeometryCollection; land: GeometryCollection }>;
const LAND = feature(topology, topology.objects.land);
const BORDERS = mesh(topology, topology.objects.countries, (a, b) => a !== b);
const NO_PLACES: InvestorPlace[] = [];
const GRATICULE = geoGraticule10();

const SIZE = 640;
const BASE_SCALE = SIZE / 2 - 12;
const MIN_ZOOM = 1;
const MAX_ZOOM = 14;
const START: View = { lng: -75, lat: 30, zoom: 1 };
const FOCUS_ZOOM = 2.6;
const MOVE_MS = 650;
const MAX_LABELS = 26;

type View = { lng: number; lat: number; zoom: number };
export type PlaceCount = { place: InvestorPlace; count: number };

const countText = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const wrapLng = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;

function GlobeButton({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className="h-9 w-9 rounded-lg border border-zinc-300 bg-background text-lg leading-none text-foreground hover:border-zinc-500 dark:border-zinc-700"
    >
      {children}
    </button>
  );
}

export function InvestorGlobe({ places, dotClass, backdrop = NO_PLACES, route = NO_PLACES, selectedId, onSelect }: { places: PlaceCount[]; dotClass: string; backdrop?: InvestorPlace[]; route?: InvestorPlace[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<View>(START);
  const viewRef = useRef(view);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; from: View; moved: boolean } | null>(null);
  const frame = useRef(0);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // Turn the globe to the selected city, the short way round.
  const target = places.find((p) => p.place.id === selectedId)?.place;
  const targetLng = target?.lng;
  const targetLat = target?.lat;
  useEffect(() => {
    if (targetLng === undefined || targetLat === undefined) return;
    const from = viewRef.current;
    const turn = wrapLng(targetLng - from.lng);
    const zoom = Math.max(from.zoom, FOCUS_ZOOM);
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : MOVE_MS;
    const start = performance.now();
    const step = (now: number) => {
      const t = duration ? clamp((now - start) / duration, 0, 1) : 1;
      const e = 1 - (1 - t) ** 3;
      setView({ lng: wrapLng(from.lng + turn * e), lat: from.lat + (targetLat - from.lat) * e, zoom: from.zoom + (zoom - from.zoom) * e });
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [targetLng, targetLat]);

  const zoomBy = (factor: number) => {
    cancelAnimationFrame(frame.current);
    setView((v) => ({ ...v, zoom: clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM) }));
  };

  const reset = () => {
    cancelAnimationFrame(frame.current);
    setView(START);
  };

  // React's wheel listener is passive, so it can't stop the page from scrolling along.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.0025));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  const scale = BASE_SCALE * view.zoom;
  const { paths, dots, specks } = useMemo(() => {
    const projection = geoOrthographic()
      .translate([SIZE / 2, SIZE / 2])
      .scale(scale)
      .rotate([-view.lng, -view.lat])
      .clipAngle(90)
      .clipExtent([[0, 0], [SIZE, SIZE]]);
    const path = geoPath(projection);
    const isTour = route.length > 0; // few stops, some close together: smaller dots, and every one gets its name
    const visible = places.flatMap(({ place, count }) => {
      if (geoDistance([place.lng, place.lat], [view.lng, view.lat]) > Math.PI / 2 - 0.02) return [];
      const xy = projection([place.lng, place.lat]);
      if (!xy || xy[0] < 0 || xy[0] > SIZE || xy[1] < 0 || xy[1] > SIZE) return [];
      return [{ place, count, x: xy[0], y: xy[1], r: isTour ? 4 + Math.sqrt(count) * 0.4 : 2.5 + Math.sqrt(count) * 1.35 }];
    });
    visible.sort((a, b) => b.count - a.count);

    // Biggest cities get their name first; a label that would cover another one is left out.
    const boxes: { x: number; y: number; w: number }[] = [];
    const labelled = visible.map((d) => {
      const w = d.place.city.length * 6.4;
      const right = { x: d.x + d.r + 4, y: d.y, w };
      const options = isTour ? [right, { x: d.x - w / 2, y: d.y - d.r - 10, w }, { x: d.x - w / 2, y: d.y + d.r + 11, w }] : [right];
      const box = options.find((o) => o.x + w < SIZE && boxes.every((b) => Math.abs(b.y - o.y) > 13 || o.x > b.x + b.w || b.x > o.x + o.w));
      const free = box !== undefined && boxes.length < MAX_LABELS;
      if (free) boxes.push(box);
      return { ...d, label: free, labelX: (box ?? right).x, labelY: (box ?? right).y };
    });
    const specks = backdrop.flatMap((p) => {
      const xy = geoDistance([p.lng, p.lat], [view.lng, view.lat]) > Math.PI / 2 - 0.02 ? null : projection([p.lng, p.lat]);
      return xy && xy[0] > 0 && xy[0] < SIZE && xy[1] > 0 && xy[1] < SIZE ? [{ id: p.id, x: xy[0], y: xy[1] }] : [];
    });
    const line = route.length > 1 ? (path({ type: "LineString", coordinates: route.map((p) => [p.lng, p.lat]) }) ?? "") : "";
    return { specks, paths: { line, land: path(LAND) ?? "", borders: path(BORDERS) ?? "", graticule: path(GRATICULE) ?? "" }, dots: labelled };
  }, [places, backdrop, route, scale, view.lng, view.lat]);

  const hovered = dots.find((d) => d.place.id === hoverId);

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="mx-auto block max-h-[calc(100vh-11rem)] w-full cursor-grab touch-none select-none active:cursor-grabbing"
        role="group"
        aria-label="Globe of investor locations. Drag to turn, scroll to zoom."
        onPointerDown={(e) => {
          cancelAnimationFrame(frame.current);
          drag.current = { x: e.clientX, y: e.clientY, from: view, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          const dy = e.clientY - d.y;
          if (!d.moved && Math.hypot(dx, dy) < 4) return;
          if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId); // only once it is a drag, so clicks still reach the dots
          d.moved = true;
          setHoverId(null);
          const degrees = ((SIZE / e.currentTarget.getBoundingClientRect().width) * 180) / Math.PI / scale;
          setView({ ...d.from, lng: wrapLng(d.from.lng - dx * degrees), lat: clamp(d.from.lat + dy * degrees, -85, 85) });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <circle cx={SIZE / 2} cy={SIZE / 2} r={scale} className="fill-zinc-50 stroke-zinc-300 dark:fill-zinc-950 dark:stroke-zinc-600" />
        <path d={paths.graticule} fill="none" strokeWidth={0.5} className="stroke-zinc-200 dark:stroke-zinc-800" />
        <path d={paths.land} className="fill-zinc-200 dark:fill-zinc-800" />
        <path d={paths.borders} fill="none" strokeWidth={0.5} className="stroke-zinc-400 dark:stroke-zinc-600" />

        {specks.map((s) => (
          <circle key={s.id} cx={s.x} cy={s.y} r={1.8} pointerEvents="none" className="fill-foreground/40" />
        ))}
        {paths.line && <path d={paths.line} fill="none" strokeWidth={1.2} strokeDasharray="4 4" pointerEvents="none" className="stroke-accent/60" />}

        {[...dots].reverse().map((d) => {
          const selected = d.place.id === selectedId;
          return (
            <g
              key={d.place.id}
              role="button"
              tabIndex={0}
              aria-label={`${d.place.city}, ${countText(d.count)}`}
              className="cursor-pointer outline-none [&:focus-visible>circle:first-child]:stroke-foreground"
              onMouseEnter={() => !drag.current?.moved && setHoverId(d.place.id)}
              onMouseLeave={() => setHoverId(null)}
              onFocus={() => setHoverId(d.place.id)}
              onBlur={() => setHoverId(null)}
              onClick={() => onSelect(d.place.id)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect(d.place.id))}
            >
              <circle cx={d.x} cy={d.y} r={d.r + 5} strokeWidth={selected ? 1.5 : 0} className={selected ? "fill-foreground/20 stroke-foreground" : "fill-foreground/10"} />
              <circle cx={d.x} cy={d.y} r={d.r} className={dotClass} />
            </g>
          );
        })}
        {dots.map(
          (d) =>
            (d.label || d.place.id === selectedId) && (
              <text
                key={d.place.id}
                x={d.labelX}
                y={d.labelY}
                dominantBaseline="middle"
                pointerEvents="none"
                strokeWidth={3}
                paintOrder="stroke"
                className={`fill-foreground stroke-background text-[11px] ${d.place.id === selectedId ? "font-bold" : "font-medium"}`}
              >
                {d.place.city}
              </text>
            )
        )}
      </svg>

      {hovered && (
        <div
          className="pointer-events-none absolute right-0 bottom-0 rounded-lg border border-zinc-200 bg-background px-3 py-2 text-sm shadow-lg dark:border-zinc-700"
          role="status"
        >
          <span className="font-semibold text-foreground">{hovered.place.city}</span>
          <span className="text-zinc-500 dark:text-zinc-400"> · {countText(hovered.count)}</span>
        </div>
      )}

      <div className="absolute top-0 right-0 flex flex-col gap-1">
        <GlobeButton label="Zoom in" onClick={() => zoomBy(1.6)}>+</GlobeButton>
        <GlobeButton label="Zoom out" onClick={() => zoomBy(1 / 1.6)}>−</GlobeButton>
        <GlobeButton label="Reset the globe" onClick={reset}>⟲</GlobeButton>
      </div>
    </div>
  );
}
