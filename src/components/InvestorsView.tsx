"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { InvestorGlobe, type PlaceCount } from "@/components/InvestorGlobe";
import { RelativeTime } from "@/components/RelativeTime";
import type { AccessPerson, Investor, InvestorData } from "@/types/investor";

const NO_CITY = "no-city"; // nothing known
const AREA = "area:"; // + country code: country known, city not
const INVESTOR_SOURCE = { own: "", firm: "firm’s location", notes: "from Attio notes", phone: "from phone number", email: "from email address" };

type Group = "attio" | "access"; // black dots | red dots
const plural = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const PLACE_SOURCE = { linkedin: "", filing: "SEC filing address", firm: "firm’s location", spv: "SPV’s address" };
const countryName = (code: string | null) => {
  if (!code) return "";
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** "California, United States" for someone whose city is not known */
const areaName = (i: { country: string | null; region: string | null }) => [i.region, countryName(i.country)].filter((v, n, all) => v && all.indexOf(v) === n).join(", ");
/** The row someone without a city is listed under */
const areaOf = (p: Investor | AccessPerson) => ("country" in p && p.country ? AREA + p.country : NO_CITY);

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
        {[i.types.join(", "), i.checkSize && `Check size ${i.checkSize}`, city, i.placeSource && INVESTOR_SOURCE[i.placeSource]].filter(Boolean).join(" · ")}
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

function AccessRow({ person: p, city, company }: { person: AccessPerson; city: string | null; company: string | null }) {
  const shown = company ? p.companies.filter((c) => c.id === company) : p.companies;
  const names = [...new Map(p.companies.map((c) => [c.id, c.name]))];
  const vias = [...new Set(shown.map((c) => c.via))];
  return (
    <li className="py-4">
      <h3 className="font-heading text-base font-semibold text-foreground">
        <span aria-hidden className="mr-2 inline-block h-2 w-2 rounded-full bg-red-600 align-middle" />
        {p.name}
      </h3>
      <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-400">{shown[0].role}</p>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400" title={vias.join("\n")}>
        {p.groups.includes("Institution") && !p.groups.includes("SPV") ? "At" : "Via"} {vias.slice(0, 2).join(", ")}
        {vias.length > 2 && ` and ${vias.length - 2} more`}
      </p>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {[p.groups.map((g) => (g === "SPV" ? "SPV related person" : "Institutional decision-maker")).join(", "), city, p.placeSource && PLACE_SOURCE[p.placeSource]].filter(Boolean).join(" · ")}
      </p>
      <p className="mt-1 text-sm text-foreground">
        Named on{" "}
        {names.map(([id, name], n) => (
          <span key={id}>
            {n > 0 && ", "}
            <Link href={`/companies/${id}`} className="hover:underline">
              {name}
            </Link>
          </span>
        ))}
      </p>
      <p className="mt-1 text-sm">
        <a href={p.linkedin ?? p.linkedinSearch} target="_blank" rel="noreferrer" className={p.linkedin ? "font-medium text-accent hover:underline" : "text-zinc-500 hover:underline dark:text-zinc-400"}>
          {p.linkedin ? "LinkedIn" : "Search LinkedIn"}
        </a>
      </p>
    </li>
  );
}

function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-xs font-medium ${
        active ? "border-foreground bg-foreground text-background" : "border-zinc-300 text-zinc-600 hover:border-zinc-500 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
      }`}
    >
      {children}
    </button>
  );
}

export function InvestorsView() {
  const [data, setData] = useState<InvestorData | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState<Group>("attio");
  const [type, setType] = useState<string | null>(null);
  const [company, setCompany] = useState<string | null>(null);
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
  const cityOf = (i: Investor | AccessPerson) => (i.place ? (placeById.get(i.place)?.city ?? null) : null);

  const types = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of data?.investors ?? []) for (const t of i.types) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [data]);

  const companies = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; count: number }>();
    for (const p of data?.access ?? [])
      for (const [id, name] of new Map(p.companies.map((c) => [c.id, c.name]))) byId.set(id, { id, name, count: (byId.get(id)?.count ?? 0) + 1 });
    return [...byId.values()].sort((a, b) => b.count - a.count);
  }, [data]);

  const query = search.trim().toLowerCase();
  const matches = useMemo(
    () =>
      (group === "access" ? [] : (data?.investors ?? [])).filter((i) => {
        if (type && !i.types.includes(type)) return false;
        const place = i.place ? placeById.get(i.place) : null;
        return !query || [i.name, i.firm, place?.city, countryName(place?.country ?? i.country), i.region, ...i.interests].some((v) => v?.toLowerCase().includes(query));
      }),
    [data, group, type, query, placeById]
  );
  const accessMatches = useMemo(
    () =>
      (group === "attio" ? [] : (data?.access ?? [])).filter((p) => {
        if (company && !p.companies.some((c) => c.id === company)) return false;
        const place = p.place ? placeById.get(p.place) : null;
        return !query || [p.name, place?.city, countryName(place?.country ?? null), ...p.companies.flatMap((c) => [c.name, c.via])].some((v) => v?.toLowerCase().includes(query));
      }),
    [data, group, company, query, placeById]
  );

  const counts: PlaceCount[] = useMemo(() => {
    const byPlace = new Map<string, number>();
    for (const p of [...matches, ...accessMatches]) if (p.place) byPlace.set(p.place, (byPlace.get(p.place) ?? 0) + 1);
    return [...byPlace].map(([id, count]) => ({ place: placeById.get(id)!, count })).sort((a, b) => b.count - a.count || a.place.city.localeCompare(b.place.city));
  }, [matches, accessMatches, placeById]);

  if (failed) return <p className="px-6 py-16 text-sm text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Investors couldn&apos;t be loaded from Attio. Refresh the page to try again.</p>;
  if (!data) return <p className="px-6 py-16 text-sm text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Loading investors from Attio…</p>;

  const inPlace = (p: Investor | AccessPerson) => !selected || (p.place ?? areaOf(p)) === selected;
  const areaCounts = new Map<string, number>();
  for (const p of [...matches, ...accessMatches]) if (!p.place) areaCounts.set(areaOf(p), (areaCounts.get(areaOf(p)) ?? 0) + 1);
  const areas = [...areaCounts]
    .sort((a, b) => Number(a[0] === NO_CITY) - Number(b[0] === NO_CITY) || b[1] - a[1])
    .map(([id, count]) => ({ id, city: id === NO_CITY ? "Place not known" : countryName(id.slice(AREA.length)), note: id === NO_CITY ? "" : "city not known", count }));
  const listing = selected !== null || query !== "" || company !== null;
  const shown = listing ? matches.filter(inPlace) : [];
  const shownAccess = listing ? accessMatches.filter(inPlace) : [];
  const companyName = companies.find((c) => c.id === company)?.name;
  const pickGroup = (g: Group) => {
    setGroup(g);
    setType(null);
    setCompany(null);
    setSelected(null);
  };
  const place = selected ? placeById.get(selected) : null;
  const area = areas.find((a) => a.id === selected);

  return (
    <div className="grid gap-8 px-6 py-8 sm:px-10 lg:grid-cols-[24rem_1fr] lg:px-16">
      <section className="order-2 min-w-0 lg:order-1 lg:h-[calc(100vh-11rem)] lg:overflow-y-auto lg:pr-3">
        {selected && (
          <button onClick={() => setSelected(null)} className="mb-3 text-sm text-zinc-500 hover:text-foreground dark:text-zinc-400">
            ← All cities
          </button>
        )}
        <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground">{area?.city ?? (place?.city ?? (companyName ? `Access to ${companyName}` : group === "access" ? "Company access" : "Our investors"))}</h1>
        {selected && (
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {[plural(shown.length + shownAccess.length), place && countryName(place.country), area?.note].filter(Boolean).join(" · ")}
          </p>
        )}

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
          <FilterButton active={group === "attio"} onClick={() => pickGroup("attio")}>
            <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-full ${group === "attio" ? "bg-background" : "bg-foreground"}`} />
            Our investors {data.investors.length}
          </FilterButton>
          <FilterButton active={group === "access"} onClick={() => pickGroup("access")}>
            <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full bg-red-600" />
            Company access {data.access.length}
          </FilterButton>
        </div>
        {group === "attio" && (
          <>
            <h2 className="mt-4 text-xs font-medium text-zinc-500 dark:text-zinc-400">By type</h2>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {types.map(([t, n]) => (
                <FilterButton
                  key={t}
                  active={type === t}
                  onClick={() => {
                    setType(type === t ? null : t);
                    setSelected(null);
                  }}
                >
                  {t} {n}
                </FilterButton>
              ))}
            </div>
          </>
        )}
        {group === "access" && (
          <>
            <h2 className="mt-4 text-xs font-medium text-zinc-500 dark:text-zinc-400">Who has access, by company · SEC filing</h2>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {companies.map((c) => (
                <FilterButton
                  key={c.id}
                  active={company === c.id}
                  onClick={() => {
                    setCompany(company === c.id ? null : c.id);
                    setSelected(null);
                  }}
                >
                  {c.name} {c.count}
                </FilterButton>
              ))}
            </div>
          </>
        )}

        {listing ? (
          shown.length + shownAccess.length > 0 ? (
            <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">
              {shownAccess.map((p) => (
                <AccessRow key={p.id} person={p} city={selected ? null : (cityOf(p) ?? "Place not known")} company={company} />
              ))}
              {shown.map((i) => (
                <InvestorRow key={i.id} investor={i} city={selected && !(area && i.region) ? null : (cityOf(i) ?? areaName(i))} />
              ))}
            </ul>
          ) : (
            <p className="mt-6 text-sm text-zinc-500 dark:text-zinc-400">Nobody matches.</p>
          )
        ) : (
          <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">
            {[...counts.map(({ place: p, count }) => ({ id: p.id, city: p.city, note: countryName(p.country) === p.city ? "" : countryName(p.country), count })), ...areas].map((c) => (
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
        <InvestorGlobe places={counts} dotClass={group === "access" ? "fill-red-600" : "fill-foreground"} selectedId={selected} onSelect={setSelected} />
        <p className="mt-3 text-center text-xs text-zinc-500 dark:text-zinc-400">{group === "access" ? "People with access to a company." : "Our investors from Attio."} Bigger dots have more people. Drag to turn, scroll to zoom, click a city to see who is there.</p>
      </section>
    </div>
  );
}
