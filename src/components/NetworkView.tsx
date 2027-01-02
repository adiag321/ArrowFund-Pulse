"use client";

import Link from "next/link";
import { memo, useDeferredValue, useEffect, useMemo, useState } from "react";
import { RelativeTime } from "@/components/RelativeTime";
import { SearchInput } from "@/components/SearchInput";
import { blocksText, dealDeskLink, useBlockCounts, Wants } from "@/components/Wants";
import { PRIORITY_LABEL, type Area, type NetworkData, type NetworkPerson } from "@/types/investor";

const DAY = 86_400_000;
const PAGE = 25;
const SHOWN_COMPANIES = 8;
const CENTRE = 430;
const SIZE = CENTRE * 2;
const DOT_ROOM = 14; // distance between two dots when there is room
const GAP = 0.05; // radians left free between two kinds of investors

// The closer to the middle, the more recent the last contact (email, call or meeting in Attio).
const RINGS = [
  { id: "close", label: "Close", edge: "30 days", when: "last 30 days", days: 30, from: 50, to: 134 },
  { id: "warm", label: "Warm", edge: "90 days", when: "31 to 90 days ago", days: 90, from: 152, to: 214 },
  { id: "drifting", label: "Drifting away", edge: "6 months", when: "3 to 6 months ago", days: 180, from: 232, to: 282 },
  { id: "far", label: "Out of touch", edge: "Longer", when: "over 6 months ago", days: Infinity, from: 300, to: 344 },
  { id: "never", label: "Not contacted yet", edge: null, when: "no contact in Attio", days: null, from: 362, to: 402 },
] as const;
type RingId = (typeof RINGS)[number]["id"];

const AREAS: Area[] = ["Asia", "Middle East", "Europe", "Americas"];

// One kind per person: the first that fits, so a family office that also brokers counts as a family office.
const KINDS: { id: string; label: string; types: string[] }[] = [
  { id: "fo", label: "Family offices", types: ["Family office"] },
  { id: "lp", label: "LPs", types: ["LP"] },
  { id: "gp", label: "GPs and VCs", types: ["GP", "VC"] },
  { id: "inst", label: "Institutions", types: ["Institutional", "RIA", "Dedicated fund", "Discretionary"] },
  { id: "broker", label: "Brokers", types: ["Broker"] },
  { id: "firm", label: "Investment firms", types: ["Investment firm", "Asset manager", "Private equity", "Secondaries fund"] },
  { id: "buyer", label: "Angels and buyers", types: ["Angel", "Other buyer", "Asian investor list", "Type not set"] },
  { id: "founder", label: "Founders", types: ["Founder", "Seller"] },
  { id: "insider", label: "Insiders", types: ["At a company we follow"] },
  { id: "adviser", label: "Advisers", types: ["Lawyer or adviser"] },
  { id: "friend", label: "Friends", types: [] },
];
const kindOf = (i: NetworkPerson) => KINDS.find((k) => k.types.some((t) => i.types.includes(t)))?.id ?? "friend";

type Dot = { i: NetworkPerson; ring: RingId; kind: string; priority: boolean; x: number; y: number; size: number };
type Slice = { id: string; label: string; from: number; to: number };

const polar = (r: number, angle: number) => ({ x: CENTRE + r * Math.sin(angle), y: CENTRE - r * Math.cos(angle) });

/** Every kind gets a slice as wide as its share; inside it each ring is filled row by row, the most recent contact first. */
function arrange(investors: NetworkPerson[], now: number): { dots: Dot[]; slices: Slice[] } {
  const all = investors.map((i) => {
    const days = i.lastContacted ? (now - Date.parse(i.lastContacted)) / DAY : null;
    return { i, kind: kindOf(i), ring: RINGS.find((r) => (days === null ? r.days === null : r.days !== null && days <= r.days))!.id, priority: i.types.includes(PRIORITY_LABEL) };
  });
  const kinds = KINDS.map((k) => ({ ...k, n: all.filter((d) => d.kind === k.id).length })).filter((k) => k.n > 0);
  const weight = (n: number) => Math.max(7, Math.sqrt(n)); // softened, or the small groups would be slivers without room for their name
  const total = kinds.reduce((sum, k) => sum + weight(k.n), 0);
  const dots: Dot[] = [];
  const slices: Slice[] = [];
  let start = 0;
  for (const k of kinds) {
    const end = start + (weight(k.n) / total) * 2 * Math.PI;
    const [from, to] = [start + GAP / 2, end - GAP / 2];
    slices.push({ id: k.id, label: k.label, from, to });
    for (const ring of RINGS) {
      const people = all.filter((d) => d.kind === k.id && d.ring === ring.id).sort((a, b) => (b.i.lastContacted ?? "").localeCompare(a.i.lastContacted ?? ""));
      if (!people.length) continue;
      const area = ((to - from) / 2) * (ring.to ** 2 - ring.from ** 2);
      let room = Math.min(DOT_ROOM, Math.sqrt(area / people.length));
      let rows: { r: number; n: number }[] = [];
      // A little tighter until everyone fits.
      for (; ; room *= 0.97) {
        rows = [];
        for (let r = ring.from + room / 2; r <= ring.to - room / 4; r += room) rows.push({ r, n: Math.max(1, Math.floor(((to - from) * r) / room)) });
        if (rows.reduce((sum, row) => sum + row.n, 0) >= people.length) break;
      }
      let next = 0;
      for (const { r, n } of rows) {
        const here = Math.min(n, people.length - next);
        for (let c = 0; c < here; c++) dots.push({ ...people[next++], ...polar(r, from + ((c + 0.5) / here) * (to - from)), size: Math.min(3.6, room * 0.4) });
        if (next >= people.length) break;
      }
    }
    start = end;
  }
  return { dots, slices };
}

const arc = (r: number, a: number, b: number) => {
  const [p, q] = [polar(r, a), polar(r, b)];
  return `M ${p.x} ${p.y} A ${r} ${r} 0 ${Math.abs(b - a) > Math.PI ? 1 : 0} ${b > a ? 1 : 0} ${q.x} ${q.y}`;
};

const SHADE: Record<RingId, string> = { close: "fill-foreground", warm: "fill-foreground/70", drifting: "fill-foreground/50", far: "fill-foreground/35", never: "fill-foreground/20" };

/** Thousands of dots: only drawn again when the filter changes, not on every move of the pointer. */
const Dots = memo(function Dots({ dots, lit }: { dots: Dot[]; lit: Set<string> | null }) {
  return (
    <g>
      {dots.map((d) => (
        <circle key={d.i.id} cx={d.x} cy={d.y} r={d.priority ? Math.max(3.5, d.size * 1.35) : d.size} className={`${d.priority ? "fill-accent" : SHADE[d.ring]} ${lit && !lit.has(d.i.id) ? "opacity-10" : ""}`} />
      ))}
    </g>
  );
});

function Picture({ dots, slices, lit, selected, onSelect, kind, onKind }: { dots: Dot[]; slices: Slice[]; lit: Set<string> | null; selected: string | null; onSelect: (id: string) => void; kind: string | null; onKind: (id: string) => void }) {
  const [hover, setHover] = useState<Dot | null>(null);
  const find = (e: React.MouseEvent<SVGSVGElement>): Dot | null => {
    const box = e.currentTarget.getBoundingClientRect();
    const k = SIZE / box.width;
    const [x, y] = [(e.clientX - box.left) * k, (e.clientY - box.top) * k];
    let best: Dot | null = null;
    let least = Math.max(8, 14 * k); // a fingertip is wider than a dot
    for (const d of dots) {
      if (lit && !lit.has(d.i.id)) continue;
      const far = Math.hypot(d.x - x, d.y - y);
      if (far < least) [best, least] = [d, far];
    }
    return best;
  };
  const marked = hover ?? dots.find((d) => d.i.id === selected) ?? null;
  return (
    <div className="relative mx-auto max-w-[calc(100vh-9rem)] min-w-0 max-lg:max-w-2xl">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className={`block w-full select-none ${hover ? "cursor-pointer" : ""}`}
        role="img"
        aria-label="Everyone we know around ArrowFund. The closer to the middle, the more recent the last contact. The list has the same people."
        onPointerMove={(e) => e.pointerType === "mouse" && setHover(find(e))}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          const hit = find(e);
          if (hit) onSelect(hit.i.id);
        }}
      >
        {RINGS.map((r) => (
          <circle key={r.id} cx={CENTRE} cy={CENTRE} r={r.to + 9} fill="none" className="stroke-zinc-200 dark:stroke-zinc-800" />
        ))}
        {slices.map((s) => {
          const edge = s.from - GAP / 2;
          const [a, b] = [polar(40, edge), polar(RINGS.at(-1)!.to + 9, edge)];
          return <line key={s.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="stroke-zinc-200 dark:stroke-zinc-800" />;
        })}
        <Dots dots={dots} lit={lit} />
        {RINGS.map((r) => r.edge && (
          <text key={r.id} x={CENTRE} y={CENTRE - r.to - 9} textAnchor="middle" dominantBaseline="central" strokeWidth={6} paintOrder="stroke" className="fill-zinc-500 stroke-background text-[12px] max-sm:text-[19px] dark:fill-zinc-400">
            {r.edge}
          </text>
        ))}
        <circle cx={CENTRE} cy={CENTRE} r={34} className="fill-foreground" />
        <text x={CENTRE} y={CENTRE} textAnchor="middle" dominantBaseline="central" className="fill-background font-heading text-[13px] font-bold">
          Arrow
        </text>
        {slices.map((s) => {
          const mid = (s.from + s.to) / 2;
          const below = mid > Math.PI / 2 && mid < (3 * Math.PI) / 2; // turned round, so the name is never upside down
          const r = CENTRE - (below ? 6 : 14);
          return (
            <g key={s.id}>
              <path id={`slice-${s.id}`} d={below ? arc(r, s.to, s.from) : arc(r, s.from, s.to)} fill="none" />
              <text className={`cursor-pointer text-[15px] max-sm:text-[21px] ${kind === s.id ? "fill-accent font-bold" : "fill-zinc-600 font-medium dark:fill-zinc-300"}`} onClick={(e) => (e.stopPropagation(), onKind(s.id))}>
                <textPath href={`#slice-${s.id}`} startOffset="50%" textAnchor="middle">
                  {s.label}
                </textPath>
              </text>
            </g>
          );
        })}
        {marked && <circle cx={marked.x} cy={marked.y} r={9} fill="none" strokeWidth={2} pointerEvents="none" className="stroke-foreground" />}
      </svg>
      {hover && (
        <div
          role="status"
          className="pointer-events-none absolute z-10 w-max max-w-56 rounded-lg border border-zinc-200 bg-background px-3 py-2 text-sm shadow-lg dark:border-zinc-700"
          style={{ ...(hover.x > SIZE * 0.68 ? { right: `${100 - (hover.x / SIZE) * 100 + 2}%` } : { left: `${(hover.x / SIZE) * 100 + 2}%` }), top: `${(hover.y / SIZE) * 100}%` }}
        >
          <span className="block font-semibold text-foreground">{hover.i.name}</span>
          {hover.i.firm && <span className="block text-zinc-600 dark:text-zinc-400">{hover.i.firm}</span>}
          <span className="block text-xs text-zinc-500 dark:text-zinc-400">{hover.i.lastContacted ? <>Last contact <RelativeTime key={hover.i.id} iso={hover.i.lastContacted} /></> : "No contact yet"}</span>
        </div>
      )}
    </div>
  );
}

function PersonRow({ investor: i, selected, blocks }: { investor: NetworkPerson; selected: boolean; blocks: Map<string, number> }) {
  return (
    <li className={`py-3 ${selected ? "-mx-3 rounded-lg bg-zinc-100 px-3 dark:bg-zinc-900" : ""}`}>
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-heading text-base font-semibold text-foreground">
          {i.types.includes(PRIORITY_LABEL) && <span role="img" aria-label="Priority list." className="mr-2 inline-block h-2 w-2 rounded-full bg-accent align-middle" />}
          {i.name}
        </span>
        <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">{i.lastContacted ? <RelativeTime iso={i.lastContacted} /> : "No contact yet"}</span>
      </p>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{[i.jobTitle, i.firm, i.where, i.types.filter((t) => t !== PRIORITY_LABEL).join(", ")].filter(Boolean).join(" · ")}</p>
      <Wants label="Wants" wants={i.wants.filter((w) => !w.forBuyer)} blocks={blocks} />
      <Wants label="Has buyers for" wants={i.wants.filter((w) => w.forBuyer)} blocks={blocks} />
      {(i.emails.length > 0 || i.phones.length > 0) && (
        <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-foreground">
          {i.emails.map((e) => (
            <a key={e} href={`mailto:${e}`} className="min-w-0 break-all hover:text-accent hover:underline">
              {e}
            </a>
          ))}
          {i.phones.map((n) => (
            <a key={n} href={`tel:${n}`} className="whitespace-nowrap tabular-nums hover:text-accent hover:underline">
              {n}
            </a>
          ))}
        </p>
      )}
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

const choice = (active: boolean) =>
  `cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${active ? "border-foreground bg-foreground text-background" : "border-zinc-300 text-zinc-600 hover:border-zinc-500 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"}`;

export function NetworkView() {
  const [data, setData] = useState<{ people: NetworkPerson[]; now: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [ring, setRing] = useState<RingId | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const [priority, setPriority] = useState(false);
  const [area, setArea] = useState<Area | null>(null);
  const [wanted, setWanted] = useState<string | null>(null); // company key
  const [allWanted, setAllWanted] = useState(false);
  const blocks = useBlockCounts();
  const [reach, setReach] = useState(false); // only people with an email address or phone number
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/network", { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setData({ people: ((await res.json()) as NetworkData).people, now: Date.now() });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, []);

  const { dots, slices } = useMemo(() => (data ? arrange(data.people, data.now) : { dots: [], slices: [] }), [data]);
  const query = useDeferredValue(search.trim().toLowerCase());
  const beforeWanted = useMemo(
    () => dots.filter((d) => (!kind || d.kind === kind) && (!priority || d.priority) && (!area || d.i.area === area) && (!reach || d.i.emails.length + d.i.phones.length > 0) && (!query || [d.i.name, d.i.firm, d.i.jobTitle, d.i.where, ...d.i.emails, ...d.i.phones, ...d.i.wants.map((w) => w.name)].some((v) => v?.toLowerCase().includes(query)))),
    [dots, kind, priority, area, reach, query]
  );
  const inOthers = useMemo(() => (wanted ? beforeWanted.filter((d) => d.i.wants.some((w) => w.key === wanted)) : beforeWanted), [beforeWanted, wanted]);
  const shown = useMemo(() => inOthers.filter((d) => !ring || d.ring === ring), [inOthers, ring]);
  const filtered = ring !== null || kind !== null || priority || area !== null || reach || wanted !== null || query !== "";
  const lit = useMemo(() => (filtered ? new Set(shown.map((d) => d.i.id)) : null), [filtered, shown]);

  if (failed) return <p className="px-6 py-16 text-sm text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">The network couldn&apos;t be loaded from Attio. Refresh the page to try again.</p>;
  if (!data) return <p className="px-6 py-16 text-sm text-zinc-500 sm:px-10 lg:px-16 dark:text-zinc-400">Loading our network from Attio…</p>;

  // Priority people first, then whoever we spoke to last; the one picked in the picture on top.
  const list = [...shown].sort((a, b) => Number(b.i.id === selected) - Number(a.i.id === selected) || Number(b.priority) - Number(a.priority) || (b.i.lastContacted ?? "").localeCompare(a.i.lastContacted ?? ""));
  const hasContacts = data.people.some((p) => p.emails.length + p.phones.length > 0); // the server leaves them out unless told otherwise
  // Companies these people want, the most wanted first.
  const demand = new Map<string, { key: string; name: string; people: number }>();
  for (const d of beforeWanted) if (!ring || d.ring === ring) for (const w of d.i.wants) demand.set(w.key, { key: w.key, name: w.name, people: (demand.get(w.key)?.people ?? 0) + 1 });
  const companies = [...demand.values()].sort((a, b) => b.people - a.people || (blocks.get(b.key) ?? 0) - (blocks.get(a.key) ?? 0) || a.name.localeCompare(b.name));
  const shownCompanies = companies.filter((c, n) => allWanted || n < SHOWN_COMPANIES || c.key === wanted);
  const picked = dots.find((d) => d.i.id === selected);
  const change = (apply: () => void) => {
    apply();
    setSelected(null);
    setLimit(PAGE);
  };
  return (
    <div className="grid gap-8 px-6 py-8 sm:px-10 lg:grid-cols-[24rem_minmax(0,1fr)] lg:px-16">
      <section className="order-2 min-w-0 lg:order-1 lg:h-[max(calc(100vh-11rem),28rem)] lg:overflow-y-auto lg:pr-3">
        <h1 className="font-heading text-3xl font-semibold tracking-tight text-foreground">Our Network</h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{data.people.length.toLocaleString("en-US")} people from Attio: investors, brokers, founders and others around our deals. Vendors and newsletters are left out. The closer to the middle, the more recently anyone on our team was in touch.</p>
        <ul className="mt-4 divide-y divide-zinc-200 border-y border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {RINGS.map((r) => (
            <li key={r.id}>
              <button onClick={() => change(() => setRing(ring === r.id ? null : r.id))} aria-pressed={ring === r.id} className={`flex w-full cursor-pointer items-baseline justify-between gap-3 py-2 text-left hover:text-accent ${ring === r.id ? "text-accent" : "text-foreground"}`}>
                <span>
                  <span className="font-medium">{r.label}</span> <span className="text-sm text-zinc-500 dark:text-zinc-400">{r.when}</span>
                </span>
                <span className="tabular-nums">{inOthers.filter((d) => d.ring === r.id).length}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4">
          <SearchInput value={search} onChange={(v) => change(() => setSearch(v))} placeholder={hasContacts ? "Name, firm, city, email or phone" : "Name, firm, city or company"} />
        </div>
        <div className="chip-row mt-3 gap-1.5">
          <button onClick={() => change(() => setPriority(!priority))} aria-pressed={priority} className={choice(priority)}>
            <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full bg-accent" />
            Priority list
          </button>
          {slices.map((s) => (
            <button key={s.id} onClick={() => change(() => setKind(kind === s.id ? null : s.id))} aria-pressed={kind === s.id} className={choice(kind === s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="chip-row mt-2 gap-1.5">
          {AREAS.map((a) => (
            <button key={a} onClick={() => change(() => setArea(area === a ? null : a))} aria-pressed={area === a} className={choice(area === a)}>
              {a}
            </button>
          ))}
          {hasContacts && (
          <button onClick={() => change(() => setReach(!reach))} aria-pressed={reach} className={choice(reach)}>
            Has email or phone
          </button>
          )}
        </div>
        {companies.length > 0 && (
          <>
            <h2 className="mt-4 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Companies they want
              {blocks.size > 0 && (
                <>
                  {" · "}
                  <span aria-hidden className="inline-block h-2 w-2 rounded-full bg-emerald-600" /> we have blocks
                </>
              )}
            </h2>
            <div className={`${allWanted ? "flex flex-wrap" : "chip-row"} mt-1.5 gap-1.5`}>
              {shownCompanies.map((c) => (
                <button key={c.key} onClick={() => change(() => setWanted(wanted === c.key ? null : c.key))} aria-pressed={wanted === c.key} className={choice(wanted === c.key)}>
                  {blocks.has(c.key) && <span aria-label="We have blocks." role="img" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-600" />}
                  {c.name} {c.people}
                </button>
              ))}
              {companies.length > SHOWN_COMPANIES && (
                <button onClick={() => setAllWanted(!allWanted)} className="cursor-pointer px-1.5 text-xs text-zinc-500 underline underline-offset-4 dark:text-zinc-400">
                  {allWanted ? "Show fewer" : `Show all ${companies.length}`}
                </button>
              )}
            </div>
            {wanted && blocks.has(wanted) && (
              <p className="mt-2 text-sm">
                <Link href={dealDeskLink(demand.get(wanted)?.name ?? "")} className="font-medium text-accent hover:underline">
                  See our {blocksText(blocks.get(wanted)!)} in the Deal Desk
                </Link>
              </p>
            )}
          </>
        )}
        <p role="status" className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">
          {shown.length.toLocaleString("en-US")} {shown.length === 1 ? "person" : "people"}
        </p>
        <ul className="mt-1 divide-y divide-zinc-200 dark:divide-zinc-800">
          {list.slice(0, limit).map((d) => (
            <PersonRow key={d.i.id} investor={d.i} selected={d.i.id === selected} blocks={blocks} />
          ))}
        </ul>
        {list.length > limit && (
          <button onClick={() => setLimit(limit + PAGE)} className="mt-3 cursor-pointer text-sm font-medium text-accent hover:underline">
            Show more
          </button>
        )}
      </section>
      <section className="order-1 min-w-0 lg:order-2">
        <Picture dots={dots} slices={slices} lit={lit} selected={selected} onSelect={setSelected} kind={kind} onKind={(id) => change(() => setKind(kind === id ? null : id))} />
        {/* One column: the list is far below the picture, so whoever was tapped is shown here. */}
        {picked && (
          <ul className="mt-3 border-y border-zinc-200 lg:hidden dark:border-zinc-800">
            <PersonRow investor={picked.i} selected={false} blocks={blocks} />
          </ul>
        )}
        <p className="mt-2 text-center text-xs text-zinc-500 dark:text-zinc-400">
          <span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-full bg-accent" /> On our priority list. Pick a dot to see who it is; where they live is on the{" "}
          <Link href="/?section=investors" className="underline underline-offset-4">
            Investors
          </Link>{" "}
          tab.
        </p>
      </section>
    </div>
  );
}
