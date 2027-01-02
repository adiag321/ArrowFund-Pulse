"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CALLS, GROUPS, groupOf, offerText, PriceMap, costText, priceFacts } from "@/components/PriceMap";
import { BlockDetail } from "@/components/BlockDetail";
import { CompanyBlocks } from "@/components/CompanyBlocks";
import { SearchInput } from "@/components/SearchInput";
import { formatCompactUsd, formatDate } from "@/lib/pricing";
import type { DealDeskData, DeskBlock, DeskBuyer, DeskGroup } from "@/types/dealDesk";

const REFRESH_MS = 2 * 60 * 1000;
const PAGE = 40;

function BlockRow({ block: b, buyers, open, onToggle }: { block: DeskBlock; buyers: DeskBuyer[]; open: boolean; onToggle: () => void }) {
  const next = b.reasons[0] ?? (b.group === "info" ? (b.checks[0] ?? (b.missing.length ? `Ask for: ${b.missing.join("; ").toLowerCase().replace(/\bl(?=[12])/g, "L")}` : null)) : null);
  const facts = [b.structure ?? "Structure unknown", b.fees ? `Fees ${b.fees}` : "Fees unknown", b.sizeUsd === null ? "Size unknown" : formatCompactUsd(b.sizeUsd), `${buyers.length} possible ${buyers.length === 1 ? "buyer" : "buyers"}`];
  return (
    <li id={`block-${b.id}`} className="scroll-mt-[calc(var(--header-h)+1rem)]">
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
          {priceFacts(b) && <p className="mt-1 text-sm text-foreground">{priceFacts(b)}</p>}
          {b.offer?.best && <p className="mt-1 text-sm font-semibold text-accent">{offerText(b)}</p>}
          {next && <p className="mt-1 text-sm text-foreground">{next}</p>}
        </div>
        <div className="col-start-2 mt-2 text-sm sm:col-start-3 sm:mt-0 sm:text-right">
          <p className="font-semibold tabular-nums text-foreground">{costText(b)}</p>
          <p className="text-zinc-600 dark:text-zinc-400">{b.pps === null && b.valuationUsd === null ? "" : CALLS[b.call]}</p>
          <button onClick={onToggle} className="mt-1 cursor-pointer font-medium text-foreground underline underline-offset-4">
            {open ? "Close" : "See why"}
          </button>
        </div>
      </div>
      {open && <BlockDetail block={b} buyers={buyers} />}
    </li>
  );
}

export function DealDeskView() {
  const [data, setData] = useState<DealDeskData | null>(null);
  const [failed, setFailed] = useState(false);
  const [pickedGroup, setGroup] = useState<DeskGroup | null>(null);
  const asked = useSearchParams().get("q") ?? ""; // ?q= comes from Our Network
  const [search, setSearch] = useState(asked);
  const results = useRef<HTMLDivElement>(null);
  const opened = useRef(false); // ?q= is followed once, not on every refresh
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [company, setCompany] = useState<{ key: string } | null>(null); // the one opened in the chart, shown instead of the list
  // Straight down to it, also when the same one is clicked again.
  useEffect(() => {
    if (company) results.current?.scrollIntoView({ behavior: "smooth" });
  }, [company]);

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

  // Coming for one company: open it, once the chart has its final height.
  useEffect(() => {
    if (!data || !asked || opened.current) return;
    const timer = setTimeout(() => {
      opened.current = true;
      const key = data.blocks.find((b) => b.group !== "closed" && b.companyName.toLowerCase() === asked.toLowerCase())?.companyKey;
      if (key) setCompany({ key });
      else results.current?.scrollIntoView();
    }, 150);
    return () => clearTimeout(timer);
  }, [data, asked]);

  const query = search.trim().toLowerCase();
  const found = useMemo(() => (data?.blocks ?? []).filter((b) => !query || `${b.companyName} ${b.name} ${b.contacts.join(" ")} ${b.alsoListed.join(" ")}`.toLowerCase().includes(query)), [data, query]);

  if (failed && !data) return <p className="px-6 py-16 text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">The blocks could not be loaded from Attio. Try again in a minute.</p>;
  if (!data) return <p className="px-6 py-16 text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Scoring the blocks from Attio…</p>;
  if (!data.configured) return <p className="px-6 py-16 text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">This tab needs the Attio key.</p>;

  // Until someone picks a group: everything that matches the search, else the best group that has anything to show.
  const everything = pickedGroup === null && query !== "";
  const group = pickedGroup ?? (["priority", "consider", "info", "pass", "closed"] as const).find((g) => found.some((b) => b.group === g)) ?? "priority";
  const inGroup = everything ? found : found.filter((b) => b.group === group);
  const names = [...new Map(data.blocks.filter((b) => b.group !== "closed").map((b) => [b.companyKey, b.companyName]))].sort((a, b) => a[1].localeCompare(b[1]));
  const shown = company && names.some(([key]) => key === company.key) ? company.key : null;
  return (
    <div className="space-y-8 px-6 py-5 sm:px-10 lg:px-16">
      <PriceMap data={data} onOpen={(key) => setCompany({ key })} />
      <div ref={results} className="scroll-mt-[calc(var(--header-h)+1.5rem)]">
        {shown ? (
          <CompanyBlocks key={shown} companyKey={shown} data={data} onClose={() => setCompany(null)} />
        ) : (
          <>
        <h2 className="mb-3 font-heading text-xl font-semibold text-foreground">All blocks</h2>
        <div className="flex flex-wrap items-center gap-3">
          <div className="chip-row min-w-0 max-w-full gap-3">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                setGroup(g.id);
                setLimit(PAGE);
              }}
              aria-pressed={!everything && group === g.id}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${
                !everything && group === g.id
                  ? "border-foreground bg-foreground text-background"
                  : "border-zinc-300 text-zinc-600 hover:border-zinc-500 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
              }`}
            >
              {g.label} {found.filter((b) => b.group === g.id).length}
            </button>
          ))}
          </div>
          <select
            value=""
            onChange={(e) => setCompany({ key: e.target.value })}
            aria-label="Choose a company"
            className="w-full cursor-pointer rounded-full border border-zinc-300 bg-background px-4 py-2 text-sm text-foreground sm:ml-auto sm:w-52 dark:border-zinc-700"
          >
            <option value="" disabled>
              Choose a company
            </option>
            {names.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
          <div className="w-full sm:w-72">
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
        <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">{everything ? `${found.length} ${found.length === 1 ? "block matches" : "blocks match"}, from every group.` : groupOf(group).why}</p>
        <details className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          <summary className="w-fit cursor-pointer hover:text-foreground">How the score works</summary>
          <p className="mt-1 max-w-3xl">
            Blocks added or updated in Attio in the last 30 days, scored out of 100: price (30), buyers we know (25), structure and fees (20), how complete the details are (15) and how fresh it is (10).
            The price, with the upfront fee, is compared with the market price and with the newest funding round (from the last 120 days, or as the notes describe it). Good price: at or below both.
            Close to the going price: at most 15% above. Too expensive: more than 15% above both. Check the price first: the two disagree, the round is not confirmed, or the price sites are far apart. When we only know one of the two, we compare with that one.
            Structure and fees are read from the notes, so check them before you call.
          </p>
        </details>
        {inGroup.length ? (
          <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
            {inGroup.slice(0, limit).map((b) => (
              <BlockRow key={b.id} block={b} buyers={data.buyers[b.companyKey] ?? []} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} />
            ))}
          </ul>
        ) : (
          <p className="py-10 text-sm text-zinc-500 dark:text-zinc-400">{everything ? "No recent block matches." : query ? "Nothing in this group matches the search. Try another group." : "No blocks here."}</p>
        )}
        {inGroup.length > limit && (
          <button onClick={() => setLimit(limit + PAGE)} className="mt-4 cursor-pointer rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium text-foreground hover:border-zinc-500 dark:border-zinc-700">
            Show {Math.min(PAGE, inGroup.length - limit)} more
          </button>
        )}
          </>
        )}
      </div>
    </div>
  );
}
