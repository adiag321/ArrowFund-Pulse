"use client";

import { useEffect, useMemo, useState } from "react";
import { InvestorGlobe, type PlaceCount } from "@/components/InvestorGlobe";
import { RelativeTime } from "@/components/RelativeTime";
import type { Investor, InvestorData } from "@/types/investor";

const NO_CITY = "no-city";

const plural = (n: number) => `${n} ${n === 1 ? "investor" : "investors"}`;
const countryName = (code: string | null) => {
  if (!code) return "";
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

function InvestorRow({ investor: i, city }: { investor: Investor; city: string | null }) {
  const role = [i.jobTitle, i.firm].filter(Boolean).join(", ");
  return (
    <li className="py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-heading text-base font-semibold text-foreground">{i.name}</h3>
        {i.lastContacted && (
          <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
            Last contact <RelativeTime iso={i.lastContacted} />
          </span>
        )}
      </div>
      {role && <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-400">{role}</p>}
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {[i.types.join(", "), i.checkSize && `Check size ${i.checkSize}`, city, i.viaFirm && "firm’s location"].filter(Boolean).join(" · ")}
      </p>
      {i.interests.length > 0 && <p className="mt-1 text-sm text-foreground">Interested in {i.interests.join(", ")}</p>}
      <p className="mt-1 flex gap-4 text-sm">
        {i.attioUrl && (
          <a href={i.attioUrl} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
            Open in Attio
          </a>
        )}
        {i.linkedin?.startsWith("http") && (
          <a href={i.linkedin} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
            LinkedIn
          </a>
        )}
      </p>
    </li>
  );
}

export function InvestorsView() {
  const [data, setData] = useState<InvestorData | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/investors", { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setData(await res.json());
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, []);

  const placeById = useMemo(() => new Map(data?.places.map((p) => [p.id, p])), [data]);
  const cityOf = (i: Investor) => (i.place ? (placeById.get(i.place)?.city ?? null) : null);

  const types = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of data?.investors ?? []) for (const t of i.types) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [data]);

  const query = search.trim().toLowerCase();
  const matches = useMemo(
    () =>
      (data?.investors ?? []).filter((i) => {
        if (type && !i.types.includes(type)) return false;
        const place = i.place ? placeById.get(i.place) : null;
        return !query || [i.name, i.firm, place?.city, countryName(place?.country ?? i.country), ...i.interests].some((v) => v?.toLowerCase().includes(query));
      }),
    [data, type, query, placeById]
  );

  const counts: PlaceCount[] = useMemo(() => {
    const byPlace = new Map<string, number>();
    for (const i of matches) if (i.place) byPlace.set(i.place, (byPlace.get(i.place) ?? 0) + 1);
    return [...byPlace].map(([id, count]) => ({ place: placeById.get(id)!, count })).sort((a, b) => b.count - a.count || a.place.city.localeCompare(b.place.city));
  }, [matches, placeById]);

  if (failed) return <p className="px-6 py-16 text-sm text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Investors couldn&apos;t be loaded from Attio. Refresh the page to try again.</p>;
  if (!data) return <p className="px-6 py-16 text-sm text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Loading investors from Attio…</p>;

  const noCity = matches.filter((i) => !i.place);
  const place = selected && selected !== NO_CITY ? placeById.get(selected) : null;
  const shown = selected === NO_CITY ? noCity : selected ? matches.filter((i) => i.place === selected) : query ? matches : null;

  return (
    <div className="grid gap-8 px-6 py-8 sm:px-10 lg:grid-cols-[24rem_1fr] lg:px-16">
      <section className="order-2 min-w-0 lg:order-1 lg:h-[calc(100vh-11rem)] lg:overflow-y-auto lg:pr-3">
        {selected && (
          <button onClick={() => setSelected(null)} className="mb-3 text-sm text-zinc-500 hover:text-foreground dark:text-zinc-400">
            ← All cities
          </button>
        )}
        <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground">{selected === NO_CITY ? "No city in Attio" : (place?.city ?? "Investors")}</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {selected
            ? [plural(shown?.length ?? 0), place && countryName(place.country)].filter(Boolean).join(" · ")
            : `${plural(matches.length)} in ${counts.length} ${counts.length === 1 ? "city" : "cities"}${noCity.length ? `, ${noCity.length} with no city` : ""}`}
        </p>

        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setSelected(null);
          }}
          placeholder="Find a person, firm, city or company"
          aria-label="Find a person, firm, city or company"
          className="mt-4 w-full rounded-lg border border-zinc-300 bg-background px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 dark:border-zinc-700"
        />
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[["All", data.investors.length] as const, ...types].map(([t, n]) => {
            const active = t === "All" ? type === null : type === t;
            return (
              <button
                key={t}
                onClick={() => setType(t === "All" ? null : t)}
                aria-pressed={active}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  active ? "border-foreground bg-foreground text-background" : "border-zinc-300 text-zinc-600 hover:border-zinc-500 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
                }`}
              >
                {t} {n}
              </button>
            );
          })}
        </div>

        {shown ? (
          shown.length > 0 ? (
            <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">
              {shown.map((i) => (
                <InvestorRow key={i.id} investor={i} city={selected ? (selected === NO_CITY ? countryName(i.country) : null) : cityOf(i)} />
              ))}
            </ul>
          ) : (
            <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400">No investors match.</p>
          )
        ) : (
          <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">
            {[...counts.map(({ place: p, count }) => ({ id: p.id, city: p.city, note: countryName(p.country) === p.city ? "" : countryName(p.country), count })), ...(noCity.length ? [{ id: NO_CITY, city: "No city in Attio", note: "", count: noCity.length }] : [])].map((c) => (
              <li key={c.id}>
                <button onClick={() => setSelected(c.id)} className="flex w-full items-baseline justify-between gap-3 py-2.5 text-left hover:text-accent">
                  <span>
                    <span className="font-medium">{c.city}</span> <span className="text-sm text-zinc-500 dark:text-zinc-400">{c.note}</span>
                  </span>
                  <span className="font-mono text-sm">{c.count}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="order-1 min-w-0 lg:order-2">
        <InvestorGlobe places={counts} selectedId={selected} onSelect={setSelected} />
        <p className="mt-3 text-center text-xs text-zinc-500 dark:text-zinc-400">Bigger dots have more investors. Drag to turn, scroll to zoom, click a city to see who is there.</p>
      </section>
    </div>
  );
}
