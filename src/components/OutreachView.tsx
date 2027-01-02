"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import outreach from "../../data/outreach.json";
import { FirmLogo, HeatLegend, OutreachHeatMap, type HeatGroup, type Tier } from "@/components/OutreachHeatMap";
import { accessLines, OutreachAccess } from "@/components/OutreachAccess";
import { chip, peopleText, Person, plain } from "@/components/OutreachParts";
import { SearchInput } from "@/components/SearchInput";
import { formatDate } from "@/lib/pricing";
import type { KnownContact, OutreachContacts, OutreachFirm, OutreachGroup } from "@/types/outreach";

const FIRMS = outreach.firms as OutreachFirm[];
const GROUPS: HeatGroup[] = [
  { id: "bank", label: "Banks & asset managers", short: "Banks", color: "#2563eb" },
  { id: "early", label: "Early-stage VCs (upstream)", short: "Early VCs", color: "#c2410c" },
  { id: "growth", label: "Late-stage VCs (downstream)", short: "Late VCs", color: "#7c3aed" },
  { id: "sec", label: "Secondary buyers", short: "Secondaries", color: "#15803d" },
  { id: "buyout", label: "Private equity (buyout)", short: "Buyout", color: "#db2777" },
  { id: "fof", label: "Funds of funds & family offices", short: "FoFs & family offices", color: "#a16207" },
  { id: "corp", label: "Corporate & strategic", short: "Corporate", color: "#0780a8" },
];
const groupOf = (id: OutreachGroup) => GROUPS.find((g) => g.id === id)!;
const TIERS: { id: Tier; label: string; why: string }[] = [
  { id: 0, label: "In touch", why: "contact in the last 90 days" },
  { id: 1, label: "Known", why: "older contact, or connected on LinkedIn" },
  { id: 2, label: "No contact yet", why: "we have not been in touch with anyone there" },
];
const RECENT_MS = 90 * 86_400_000;
const SHOWN_CONTACTS = 5;

// Google finds LinkedIn profiles of more people at the firm.
const findMore = (firm: string) =>
  `https://www.google.com/search?q=${encodeURIComponent(`site:linkedin.com/in "${firm.replace(/ \(.*| \/.*/, "")}" ("private markets" OR secondaries OR "growth equity")`)}`;
const trillions = (f: OutreachFirm) => Number(f.aum?.replace(/[^0-9.]/g, "") ?? 0);
const LARGEST = Math.max(...FIRMS.map(trillions));
const contactLine = (c: KnownContact) =>
  [c.lastContact && `Last contact ${formatDate(c.lastContact)}`, c.linkedinSince && `connected on LinkedIn since ${formatDate(c.linkedinSince)}`].filter(Boolean).join(", ").replace(/^c/, "C");

/** People at the firm who are in our Attio, behind a button. */
function InAttio({ title, contacts, strong }: { title: string; contacts: KnownContact[]; strong: boolean }) {
  const [open, setOpen] = useState(strong);
  const [all, setAll] = useState(false);
  return (
    <div className="mt-4">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className={`flex cursor-pointer items-center gap-1.5 text-left text-sm ${strong ? "font-medium text-foreground" : "text-zinc-600 dark:text-zinc-400"}`}>
        {strong && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />}
        <span className="underline underline-offset-4">{title}</span>
      </button>
      {open && (
        <ul className="mt-2 space-y-2">
          {contacts.slice(0, all ? undefined : SHOWN_CONTACTS).map((c, n) => (
            <li key={c.attioUrl ?? n} className="text-sm">
              <a href={c.attioUrl ?? undefined} target="_blank" rel="noopener noreferrer" className="text-foreground hover:underline">
                {c.name}
              </a>
              <span className="block break-words text-xs text-zinc-500 dark:text-zinc-400">{[c.title, contactLine(c)].filter(Boolean).join(" · ")}</span>
            </li>
          ))}
          {contacts.length > SHOWN_CONTACTS && (
            <li>
              <button onClick={() => setAll(!all)} className="cursor-pointer text-xs font-medium text-foreground underline underline-offset-4">
                {all ? "Show fewer" : `Show all ${contacts.length}`}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function FirmRow({ firm: f, contacts, open, onToggle }: { firm: OutreachFirm; contacts: OutreachContacts | null; open: boolean; onToggle: () => void }) {
  const [allHolders, setAllHolders] = useState(false);
  const known = contacts?.firms[f.id] ?? [];
  const saved = contacts?.saved[f.id] ?? [];
  const listed = new Set(f.people.map((p) => p.linkedin));
  const holders = (contacts?.access ?? []).filter((p) => p.firmIds.includes(f.id) && !listed.has(p.linkedin ?? ""));
  const group = groupOf(f.group);
  const head = (
    <>
      <FirmLogo firm={f} color={group.color} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block font-heading text-base font-semibold text-foreground">{f.name}</span>
        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
          {[f.aum ? `Manages ${f.aum.replace("~", "about ")}` : group.label, f.people.length > 0 && `${peopleText(f.people.length)} to contact`].filter(Boolean).join(" · ")}
          {known.length > 0 && <span className="font-medium text-foreground"> · We know {known.length}</span>}
        </span>
        {f.aum && (
          <span className="mt-1.5 block h-1 rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden>
            <span className="block h-1 rounded-full" style={{ width: `${(trillions(f) / LARGEST) * 100}%`, backgroundColor: group.color }} />
          </span>
        )}
      </span>
      <span className={`shrink-0 text-zinc-400 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden>
        ›
      </span>
    </>
  );
  return (
    <li data-firm={f.id} className="scroll-mt-[calc(var(--header-h)+1rem)]">
      <button onClick={onToggle} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-3 py-3 text-left hover:bg-zinc-100/70 dark:hover:bg-zinc-900/70">
        {head}
      </button>
      {open && (
        <div className="pb-5 pl-4">
          {f.note && <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">{f.note}</p>}
          {known.length > 0 && <InAttio title={`We know ${peopleText(known.length)} here`} contacts={known} strong />}
          {f.people.length > 0 && known.length > 0 && <h3 className="mt-5 mb-3 text-sm font-semibold text-foreground">Who to contact</h3>}
          <ul className="grid gap-4">
            {f.people.map((p) => (
              <Person key={p.linkedin} name={p.name} href={p.linkedin} lines={[[p.title, p.city].filter(Boolean).join(" · ")]} known={contacts?.people[p.linkedin]} />
            ))}
          </ul>
          {holders.length > 0 && (
            <>
              <h3 className="mt-5 text-sm font-semibold text-foreground">Their funds hold our companies ({holders.length})</h3>
              <ul className="mt-3 grid gap-4">
                {holders.slice(0, allHolders ? undefined : SHOWN_CONTACTS).map((p) => (
                  <Person key={p.id} name={p.name} href={p.linkedin ?? p.linkedinSearch} verified={!!p.linkedin} lines={accessLines(p, null)} known={contacts?.people[p.linkedin ?? ""]} />
                ))}
              </ul>
              {holders.length > SHOWN_CONTACTS && (
                <button onClick={() => setAllHolders(!allHolders)} className="mt-3 cursor-pointer text-xs font-medium text-foreground underline underline-offset-4">
                  {allHolders ? "Show fewer" : `Show all ${holders.length}`}
                </button>
              )}
            </>
          )}
          {saved.length > 0 && <InAttio title={`${peopleText(saved.length)} saved in Attio, no contact yet`} contacts={saved} strong={false} />}
          <a href={findMore(f.name)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm text-zinc-600 underline underline-offset-4 hover:text-foreground dark:text-zinc-400">
            Find more people on Google
          </a>
        </div>
      )}
    </li>
  );
}

export function OutreachView() {
  const [contacts, setContacts] = useState<OutreachContacts | null>(null);
  const [readAt, setReadAt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [group, setGroup] = useState<OutreachGroup | "all">("all");
  const [tier, setTier] = useState<Tier | "all">("all");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"firms" | "access">("firms");
  const [openFirm, setOpenFirm] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ id: string } | null>(null); // clicked on the map: the list scrolls to it
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/outreach", { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setContacts(await res.json());
        setReadAt(Date.now());
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const row = picked && list.current?.querySelector<HTMLElement>(`[data-firm="${picked.id}"]`);
    if (!row || !list.current) return;
    // Next to the tiles the list scrolls by itself; on a narrow screen it is below them, so the page moves.
    if (list.current.scrollHeight > list.current.clientHeight + 1) list.current.scrollTo({ top: row.offsetTop - list.current.offsetTop });
    else row.scrollIntoView();
  }, [picked]);

  const tiers = useMemo(
    () =>
      new Map<string, Tier>(
        FIRMS.map((f) => {
          const known = contacts?.firms[f.id] ?? [];
          if (known.some((c) => c.lastContact && readAt - Date.parse(c.lastContact) <= RECENT_MS)) return [f.id, 0];
          return [f.id, known.length ? 1 : 2];
        })
      ),
    [contacts, readAt]
  );
  const query = plain(search.trim());
  // A search for a firm shows everyone there; a search for a person, role or city shows only those people.
  const found = useMemo(
    () =>
      FIRMS.flatMap((f) => {
        if (!query || plain(f.name).includes(query)) return [f];
        const people = f.people.filter((p) => plain(`${p.name} ${p.title} ${p.city ?? ""}`).includes(query));
        const inAttio = [...(contacts?.firms[f.id] ?? []), ...(contacts?.saved[f.id] ?? [])].some((c) => plain(`${c.name} ${c.title ?? ""}`).includes(query));
        return people.length || inAttio ? [{ ...f, people }] : [];
      }),
    [query, contacts]
  );
  const inGroup = (f: OutreachFirm, id: OutreachGroup | "all") => id === "all" || f.group === id;
  const inTier = (f: OutreachFirm, id: Tier | "all") => id === "all" || tiers.get(f.id) === id;
  // Best known first.
  const firms = found.filter((f) => inGroup(f, group) && inTier(f, tier)).sort((a, b) => tiers.get(a.id)! - tiers.get(b.id)!);
  const shown = new Set(firms.map((f) => f.id));
  const onMap = FIRMS.map((f) => ({ id: f.id, name: f.name, group: f.group, logo: !!f.logo, tier: tiers.get(f.id)!, known: contacts?.firms[f.id]?.length ?? 0, dimmed: !shown.has(f.id) }));
  const total = firms.reduce((n, f) => n + f.people.length, 0);
  const weKnow = firms.reduce((n, f) => n + (contacts?.firms[f.id]?.length ?? 0), 0);
  const pick = (id: string) => {
    if (id === openFirm) return setOpenFirm(null);
    if (!shown.has(id)) {
      setGroup("all");
      setTier("all");
      setSearch("");
    }
    setOpenFirm(id);
    setPicked({ id });
  };

  return (
    <div className="px-6 py-8 sm:px-10 lg:px-16">
      <h1 className="font-heading text-3xl font-semibold tracking-tight text-foreground">Outreach</h1>
      <p className="mt-2 max-w-3xl text-sm text-zinc-600 dark:text-zinc-400">
        {FIRMS.length} firms, who to contact there and who we already know. Job titles come from LinkedIn search results on {formatDate(outreach.checked)}, so check the profile before you write.
      </p>
      {contacts?.configured && (
        <div className="mt-5 inline-flex rounded-full border border-zinc-300 p-1 dark:border-zinc-700">
          {([["firms", `Firms ${FIRMS.length}`], ["access", `Company access ${contacts.access.length}`]] as const).map(([id, label]) => (
            <button key={id} onClick={() => setView(id)} aria-pressed={view === id} className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium ${view === id ? "bg-foreground text-background" : "text-zinc-600 hover:text-foreground dark:text-zinc-400"}`}>
              {label}
            </button>
          ))}
        </div>
      )}
      {view === "access" && contacts && (
        <div className="mt-6">
          <OutreachAccess contacts={contacts} />
        </div>
      )}
      <div className={`${view === "firms" ? "grid" : "hidden"} mt-6 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_24rem]`}>
        {/* Too long for a phone: the list has the same information. */}
        <section className="hidden min-w-0 md:block">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <HeatLegend />
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Click a firm to see who to contact.</p>
          </div>
          <OutreachHeatMap firms={onMap} groups={GROUPS} selectedId={openFirm} onSelect={pick} />
        </section>

        <section className="min-w-0 self-start roomy:sticky roomy:top-32 roomy:flex roomy:max-h-[calc(100vh-9rem)] roomy:flex-col">
          <SearchInput value={search} onChange={setSearch} placeholder="Search firm, person, role or city" />
          <div className="chip-row mt-4 gap-2">
            {[{ id: "all" as const, short: "All", color: null }, ...GROUPS].map((g) => (
              <button key={g.id} onClick={() => setGroup(g.id)} aria-pressed={group === g.id} className={`${chip(group === g.id)} inline-flex items-center gap-1.5`}>
                {g.color && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: g.color }} aria-hidden />}
                {g.short} {found.filter((f) => inGroup(f, g.id) && inTier(f, tier)).length}
              </button>
            ))}
          </div>
          {contacts?.configured && (
            <div className="chip-row mt-2 gap-2">
              {TIERS.map((t) => (
                <button key={t.id} onClick={() => setTier(tier === t.id ? "all" : t.id)} aria-pressed={tier === t.id} title={t.why} className={chip(tier === t.id)}>
                  {t.label} {found.filter((f) => inGroup(f, group) && inTier(f, t.id)).length}
                </button>
              ))}
            </div>
          )}
          <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400" role="status">
            {firms.length} {firms.length === 1 ? "firm" : "firms"} {total > 0 && ` · ${peopleText(total)} to contact`}{contacts?.configured && ` · we know ${weKnow}`}
            {tier !== "all" && `: ${TIERS[tier].why}`}
            {!contacts && !failed && ". Checking Attio for people we already know…"}
            {failed && ". Attio could not be read, so people we already know are not marked. Try again in a minute."}
          </p>
          {firms.length ? (
            <ul ref={list} className="mt-2 divide-y divide-zinc-200 border-y border-zinc-200 roomy:min-h-0 roomy:flex-1 roomy:overflow-y-auto roomy:pr-3 dark:divide-zinc-800 dark:border-zinc-800">
              {firms.map((f) => (
                <FirmRow key={f.id} firm={f} contacts={contacts} open={openFirm === f.id || (!!query && firms.length <= 5)} onToggle={() => setOpenFirm(openFirm === f.id ? null : f.id)} />
              ))}
            </ul>
          ) : (
            <p className="py-10 text-sm text-zinc-500 dark:text-zinc-400">No firm or person matches. Try another word or button.</p>
          )}
          <p className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">Money managed is as of {formatDate(outreach.aumAsOf)}.</p>
        </section>
      </div>
    </div>
  );
}
