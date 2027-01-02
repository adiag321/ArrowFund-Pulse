"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useDeskCounts } from "@/components/useDeskCounts";
import { RelativeTime } from "@/components/RelativeTime";
import type { Signal, SignalData, SignalSource, SignalStage, SignalType } from "@/types/signal";

const TYPES: Record<SignalType, { label: string; why: string }> = {
  tender: { label: "Tender offer", why: "A live price for the shares, and employees may be selling." },
  spv: { label: "New SPV", why: "Someone set up a fund to buy into this company. They may be a buyer, a seller or a competitor." },
  funding: { label: "Funding", why: "A new round or valuation changes what your blocks are worth." },
  ipo: { label: "IPO", why: "Buyers get more interested as a listing gets closer." },
  hiring: { label: "IPO hiring", why: "Roles like investor relations or SOX (public-company controls) are often filled before a company lists." },
  ma: { label: "Acquisition", why: "If the company is being bought, shareholders may be paid out." },
  sale: { label: "Up for sale", why: "The company or part of it is looking for a buyer, so shareholders may be paid out." },
  bankruptcy: { label: "Bankruptcy or closing", why: "Shares may lose most or all of their value. Check any open block first." },
  leadership: { label: "Leadership", why: "A new CEO or CFO can move the price. A new CFO often comes before an IPO." },
  deal: { label: "Contract or approval", why: "Good material when you pitch the company." },
  pivot: { label: "Change of direction", why: "A new business or name can change what buyers will pay." },
  trouble: { label: "Trouble", why: "Know about layoffs, lawsuits and investigations before you offer a deal." },
};
const SOURCES: Record<SignalSource, string> = { news: "News", company: "Company website", sec: "SEC filings", jobs: "Job pages", gov: "Government", court: "Courts", social: "X and LinkedIn" };
const STAGES: Record<SignalStage | "unknown", string> = { early: "Early (seed to Series A)", growth: "Growth (Series B, C)", late: "Late (Series D to IPO)", unknown: "Not stated" };
const STAGE_IDS = Object.keys(STAGES) as (keyof typeof STAGES)[];
const stageKey = (s: Signal) => s.stage ?? "unknown";
const TYPE_IDS = Object.keys(TYPES) as SignalType[];
const SOURCE_IDS = Object.keys(SOURCES) as SignalSource[];
const PAGE = 40;
const OURS_FIRST = 8; // shown in "Affects our deals" until opened

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${
        active ? "border-foreground bg-foreground text-background" : "border-zinc-300 text-zinc-600 hover:border-zinc-500 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
      }`}
    >
      {children}
    </button>
  );
}

function SignalRow({ signal: s }: { signal: Signal }) {
  return (
    <li className="py-5">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className={`font-semibold ${s.type === "trouble" || s.type === "bankruptcy" ? "text-red-600 dark:text-red-400" : "text-accent"}`}>{TYPES[s.type].label}</span>
        {s.companyId ? (
          <Link href={`/companies/${s.companyId}`} className="font-semibold text-foreground hover:underline">
            {s.companyName}
          </Link>
        ) : (
          s.companyName && <span className="font-semibold text-foreground">{s.companyName}</span>
        )}
        <span className="text-xs text-zinc-500 dark:text-zinc-400">
          <RelativeTime iso={s.publishedAt} />
        </span>
      </p>
      <a href={s.url} {...(!s.url.startsWith("/") && { target: "_blank", rel: "noreferrer" })} className="mt-1 block break-words font-heading text-lg font-semibold leading-snug text-foreground hover:text-accent">
        {s.title}
      </a>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {s.sourceName}
        {s.others.length > 0 && (
          <>
            {" · also in "}
            {s.others.slice(0, 3).map((o, n) => (
              <span key={o.url}>
                {n > 0 && ", "}
                <a href={o.url} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
                  {o.sourceName}
                </a>
              </span>
            ))}
            {s.others.length > 3 && ` and ${s.others.length - 3} more`}
          </>
        )}
      </p>
    </li>
  );
}

// Long lists of filings: one row per day and kind, opened on click.
const BULK: Partial<Record<SignalType, [string, string]>> = {
  funding: ["private company reported raising money (SEC Form D)", "private companies reported raising money (SEC Form D)"],
  spv: ["new SPV or deal fund registered (SEC Form D)", "new SPVs and deal funds registered (SEC Form D)"],
  ipo: ["company filed to sell shares to the public (SEC S-1 or F-1)", "companies filed to sell shares to the public (SEC S-1 or F-1)"],
  bankruptcy: ["company filed for chapter 11 bankruptcy", "companies filed for chapter 11 bankruptcy"],
};

function BulkRow({ signals }: { signals: Signal[] }) {
  const { type, publishedAt } = signals[0];
  const [one, many] = BULK[type] ?? ["filing", "filings"];
  const date = new Date(publishedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  return (
    <li className="py-5">
      <details>
        <summary className="cursor-pointer text-foreground hover:text-accent">
          <span className={`text-sm font-semibold ${type === "bankruptcy" ? "text-red-600 dark:text-red-400" : "text-accent"}`}>{TYPES[type].label}</span>{" "}
          <span className="text-xs text-zinc-500 dark:text-zinc-400">{date}</span>
          <span className="mt-1 block font-heading text-lg font-semibold leading-snug">{count(signals.length, one, many)}</span>
        </summary>
        <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          {signals.map((s) => (
            <li key={s.id} className="min-w-0 break-words">
              <a href={s.url} target="_blank" rel="noreferrer" className="text-foreground hover:text-accent hover:underline">
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/** Rows in order, with each day's filings of one kind gathered where the first of them stands. */
function toRows(signals: Signal[]): Signal[][] {
  const rows: Signal[][] = [];
  const open = new Map<string, Signal[]>();
  for (const s of signals) {
    const key = `${s.type}:${s.publishedAt.slice(0, 10)}`;
    const row = s.bulk ? open.get(key) : undefined;
    if (row) row.push(s);
    else {
      const started = [s];
      rows.push(started);
      if (s.bulk) open.set(key, started);
    }
  }
  return rows;
}

export function SignalsView() {
  const [data, setData] = useState<SignalData | null>(null);
  const [failed, setFailed] = useState(false);
  const [type, setType] = useState<SignalType | null>(null);
  const [source, setSource] = useState<SignalSource | null>(null);
  const [stage, setStage] = useState<keyof typeof STAGES | null>(null);
  const [listedOnly, setListedOnly] = useState(false);
  const [oursOnly, setOursOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [allOurs, setAllOurs] = useState(false);
  const counts = useDeskCounts();
  const deskOf = useCallback((s: Signal) => counts[s.companyId ?? `attio:${s.companyName}`], [counts]); // in Attio but without a page here: by name

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/signals", { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setData(await res.json());
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, []);

  const query = search.trim().toLowerCase();
  // Typing a name also searches every source for that one company, 12 months back.
  const [found, setFound] = useState<{ query: string; signals: Signal[] | null }>({ query: "", signals: [] });
  useEffect(() => {
    if (query.length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/signals/company?name=${encodeURIComponent(query)}`, { signal: controller.signal });
        setFound({ query, signals: res.ok ? (await res.json()).signals : null });
      } catch {
        if (!controller.signal.aborted) setFound({ query, signals: null });
      }
    }, 900);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  const lookup = query.length < 3 ? "" : found.query !== query ? "Searching 12 months of every source…" : found.signals ? "Includes 12 months from every source for this name. Only news that can affect the company is shown." : "The 12-month search failed. Try again in a minute.";
  const all = useMemo(() => {
    const signals = data?.signals ?? [];
    if (!found.signals?.length || found.query !== query) return signals;
    const have = new Set(signals.flatMap((s) => [s.url, ...s.others.map((o) => o.url)]));
    return [...signals, ...found.signals.filter((s) => !have.has(s.url))].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }, [data, found, query]);
  // Each row of buttons counts what the other filters leave.
  const base = useMemo(
    () => all.filter((s) => (!listedOnly || s.companyId) && (!oursOnly || deskOf(s)) && (!query || s.companyName.toLowerCase().includes(query) || s.title.toLowerCase().includes(query))),
    [all, deskOf, listedOnly, oursOnly, query]
  );
  const matches = (s: Signal, skip?: "type" | "source" | "stage") =>
    (skip === "type" || !type || s.type === type) && (skip === "source" || !source || s.source === source) && (skip === "stage" || !stage || stageKey(s) === stage);
  const matching = base.filter((s) => matches(s));
  // On top: what happened at companies the team is working on.
  const isOurs = (s: Signal) => !oursOnly && !s.bulk && !!deskOf(s);
  const ours = matching.filter(isOurs);
  const shown = toRows(matching.filter((s) => !isOurs(s)));
  const change = (apply: () => void) => {
    apply();
    setLimit(PAGE);
  };

  if (failed) return <p className="px-6 py-16 text-sm text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Signals couldn&apos;t be loaded. Refresh the page to try again.</p>;
  if (!data) return <p className="px-6 py-16 text-sm text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Loading signals…</p>;

  const hasDesk = Object.keys(counts).length > 0;
  return (
    <div className="grid gap-8 px-6 py-8 sm:px-10 lg:grid-cols-[20rem_1fr] lg:px-16">
      <section className="min-w-0">
        <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground">Market Signals</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Every company, from seed to IPO. News from the last 30 days. Checked <RelativeTime iso={data.checkedAt} />.
        </p>
        <input
          type="search"
          value={search}
          onChange={(e) => change(() => setSearch(e.target.value))}
          placeholder="Find a company or word"
          aria-label="Find a company or word"
          className="mt-4 w-full rounded-lg border border-zinc-300 bg-background px-3 py-2 text-sm text-foreground placeholder:text-zinc-500 dark:border-zinc-700"
        />
        {lookup && <p role="status" className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{lookup}</p>}
        <h2 className="mt-5 text-xs font-medium text-zinc-500 dark:text-zinc-400">Signal</h2>
        <div className="chip-row mt-1.5 gap-1.5">
          {TYPE_IDS.map((t) => (
            <Chip key={t} active={type === t} onClick={() => change(() => setType(type === t ? null : t))}>
              {TYPES[t].label} {base.filter((s) => s.type === t && matches(s, "type")).length}
            </Chip>
          ))}
        </div>
        {type && <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{TYPES[type].why}</p>}
        <h2 className="mt-5 text-xs font-medium text-zinc-500 dark:text-zinc-400">Stage</h2>
        <div className="chip-row mt-1.5 gap-1.5">
          {STAGE_IDS.map((id) => (
            <Chip key={id} active={stage === id} onClick={() => change(() => setStage(stage === id ? null : id))}>
              {STAGES[id]} {base.filter((s) => stageKey(s) === id && matches(s, "stage")).length}
            </Chip>
          ))}
        </div>
        <h2 className="mt-5 text-xs font-medium text-zinc-500 dark:text-zinc-400">Source</h2>
        <div className="chip-row mt-1.5 gap-1.5">
          {SOURCE_IDS.map((id) => (
            <Chip key={id} active={source === id} onClick={() => change(() => setSource(source === id ? null : id))}>
              {SOURCES[id]} {base.filter((s) => s.source === id && matches(s, "source")).length}
            </Chip>
          ))}
        </div>
        <label className="mt-5 flex cursor-pointer items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={listedOnly} onChange={(e) => change(() => setListedOnly(e.target.checked))} className="accent-accent" />
          Only companies in our Companies tab
        </label>
        {hasDesk && (
          <label className="mt-2 flex cursor-pointer items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={oursOnly} onChange={(e) => change(() => setOursOnly(e.target.checked))} className="accent-accent" />
            Only companies we are working on
          </label>
        )}
      </section>
      <section className="min-w-0 max-w-3xl">
        {ours.length > 0 && (
          <div className="mb-10">
            <h2 className="font-heading text-xl font-bold text-foreground">Affects our deals</h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{count(ours.length, "signal", "signals")} about companies we are working on, newest first.</p>
            <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {ours.slice(0, allOurs ? undefined : OURS_FIRST).map((s) => (
                <SignalRow key={s.id} signal={s} />
              ))}
            </ul>
            {ours.length > OURS_FIRST && (
              <button onClick={() => setAllOurs(!allOurs)} className="cursor-pointer text-sm font-medium text-accent hover:underline">
                {allOurs ? "Show fewer" : `Show all ${ours.length}`}
              </button>
            )}
            {shown.length > 0 && <h2 className="mt-10 mb-5 border-t border-zinc-200 pt-8 font-heading text-xl font-bold text-foreground dark:border-zinc-800">Everything else</h2>}
          </div>
        )}
        {shown.length === 0 && ours.length > 0 ? null : shown.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">{lookup.startsWith("Searching") ? lookup : "No signals match."}</p>
        ) : (
          <ul className="-mt-5 divide-y divide-zinc-200 dark:divide-zinc-800">
            {shown.slice(0, limit).map(([s, ...rest]) => (
              s.bulk ? <BulkRow key={s.id} signals={[s, ...rest]} /> : <SignalRow key={s.id} signal={s} />
            ))}
          </ul>
        )}
        {shown.length > limit && (
          <button onClick={() => setLimit(limit + PAGE)} className="mt-4 cursor-pointer text-sm font-medium text-accent hover:underline">
            Show more
          </button>
        )}
      </section>
    </div>
  );
}
