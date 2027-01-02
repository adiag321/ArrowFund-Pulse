"use client";

import { useMemo, useRef, useState } from "react";
import { chip, peopleText, Person, plain } from "@/components/OutreachParts";
import { SearchInput } from "@/components/SearchInput";
import type { AccessContact, OutreachContacts } from "@/types/outreach";

const KINDS = [
  { id: "filing", label: "Named in SEC filings", why: "the SPV's managers and brokers, or the company's own officers and directors", bar: "bg-red-600" },
  { id: "fund", label: "Fund managers", why: "their funds hold shares in the company", bar: "bg-zinc-400 dark:bg-zinc-500" },
] as const;
type Kind = (typeof KINDS)[number]["id"];
const kindOf = (p: AccessContact): Kind => (p.groups.includes("SPV") ? "filing" : "fund");
const PAGE = 40;

/** What someone does, for one company or, without one, for all of them. */
export function accessLines(p: AccessContact, companyId: string | null): string[] {
  const rows = p.companies.filter((c) => !companyId || c.id === companyId);
  const names = [...new Set(rows.map((c) => c.name))];
  const vias = [...new Set(rows.map((c) => c.via))];
  const via = vias.length > 2 ? `${vias.slice(0, 2).join("; ")} and ${vias.length - 2} more` : vias.join("; ");
  return [`${rows[0]?.role ? `${rows[0].role.replace(/^PM: /, "")}, ` : ""}${via}`, [companyId ? null : names.join(", "), p.city].filter(Boolean).join(" · ")].filter(Boolean);
}

export function OutreachAccess({ contacts }: { contacts: OutreachContacts }) {
  const [company, setCompany] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind | "all">("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const people = useRef<HTMLElement>(null);

  const companies = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; filing: number; fund: number }>();
    for (const p of contacts.access) {
      for (const [id, name] of new Map(p.companies.map((c) => [c.id, c.name]))) {
        const row = byId.get(id) ?? { id, name, filing: 0, fund: 0 };
        row[kindOf(p)]++;
        byId.set(id, row);
      }
    }
    return [...byId.values()].sort((a, b) => b.filing + b.fund - a.filing - a.fund);
  }, [contacts]);
  const most = Math.max(...companies.map((c) => c.filing + c.fund));
  const query = plain(search.trim());
  const found = contacts.access
    .filter((p) => (!company || p.companies.some((c) => c.id === company)) && (!query || plain(`${p.name} ${p.city ?? ""} ${p.companies.map((c) => `${c.name} ${c.via} ${c.role}`).join(" ")}`).includes(query)))
    // People with a checked LinkedIn profile and people we know are the easiest to reach.
    .sort((a, b) => Number(!!contacts.people[b.linkedin ?? ""]) - Number(!!contacts.people[a.linkedin ?? ""]) || Number(!!b.linkedin) - Number(!!a.linkedin));
  const shown = found.filter((p) => kind === "all" || kindOf(p) === kind);
  const name = companies.find((c) => c.id === company)?.name;
  const pick = (id: string) => {
    setCompany(id === company ? null : id);
    setLimit(PAGE);
    if (id !== company && window.innerWidth < 1024) people.current?.scrollIntoView({ behavior: "smooth" }); // one column: the people are below
  };

  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="min-w-0 self-start roomy:sticky roomy:top-[calc(var(--header-h)+1rem)]">
        <h2 className="font-heading text-lg font-semibold text-foreground">Who has access, by company</h2>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
          {KINDS.map((k) => (
            <li key={k.id} className="flex items-center gap-1.5">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${k.bar}`} aria-hidden />
              {k.label}: {k.why}
            </li>
          ))}
        </ul>
        <ul className="mt-4">
          {companies.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => pick(c.id)}
                aria-pressed={company === c.id}
                title={`${c.filing} named in SEC filings, ${c.fund} fund managers`}
                className={`grid w-full cursor-pointer grid-cols-[6.5rem_1fr_2.5rem] items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm sm:grid-cols-[10rem_1fr_2.5rem] ${company === c.id ? "bg-zinc-200/70 dark:bg-zinc-800" : "hover:bg-zinc-100 dark:hover:bg-zinc-900"} ${company && company !== c.id ? "opacity-50" : ""}`}
              >
                <span className="truncate font-medium text-foreground">{c.name}</span>
                <span className="flex h-4 gap-0.5" aria-hidden>
                  {c.filing > 0 && <span className={`rounded-sm ${KINDS[0].bar}`} style={{ width: `${(c.filing / most) * 100}%` }} />}
                  {c.fund > 0 && <span className={`rounded-sm ${KINDS[1].bar}`} style={{ width: `${(c.fund / most) * 100}%` }} />}
                </span>
                <span className="text-right tabular-nums text-foreground">{c.filing + c.fund}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section ref={people} className="min-w-0 scroll-mt-[calc(var(--header-h)+1rem)]">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setLimit(PAGE);
          }}
          placeholder="Search person, SPV, fund or city"
        />
        <div className="chip-row mt-4 gap-2">
          <button onClick={() => setKind("all")} aria-pressed={kind === "all"} className={chip(kind === "all")}>
            All {found.length}
          </button>
          {KINDS.map((k) => (
            <button key={k.id} onClick={() => setKind(k.id)} aria-pressed={kind === k.id} className={chip(kind === k.id)}>
              {k.label} {found.filter((p) => kindOf(p) === k.id).length}
            </button>
          ))}
        </div>
        <p className="mt-4 flex flex-wrap gap-x-3 text-sm text-zinc-600 dark:text-zinc-400" role="status">
          <span>
            {name && <span className="font-semibold text-foreground">{name}: </span>}
            {peopleText(shown.length)}
          </span>
          {company && (
            <button onClick={() => pick(company)} className="cursor-pointer font-medium text-foreground underline underline-offset-4">
              Show all companies
            </button>
          )}
        </p>
        <ul className="mt-4 grid gap-4">
          {shown.slice(0, limit).map((p) => (
            <Person key={p.id} name={p.name} href={p.linkedin ?? p.linkedinSearch} verified={!!p.linkedin} lines={accessLines(p, company)} known={contacts.people[p.linkedin ?? ""]} />
          ))}
        </ul>
        {shown.length > limit && (
          <button onClick={() => setLimit(limit + PAGE)} className="mt-5 cursor-pointer rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium text-foreground hover:border-zinc-500 dark:border-zinc-700">
            Show {Math.min(PAGE, shown.length - limit)} more
          </button>
        )}
      </section>
    </div>
  );
}
