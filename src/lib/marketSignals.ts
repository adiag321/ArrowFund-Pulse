// Market Signals tab: events (tender offers, rounds, IPO steps, CEO changes...) for the companies in the
// directory and, through wideSignals.ts, for any other company, read live and cached by /api/signals. Display-only, like liveCompanyNews: nothing here is
// written to Blob or changes a company's numbers. Sources:
// - Google News: press, plus the X and LinkedIn posts it indexes (neither site offers free access)
// - the companies' own sites and press-release wires, also through Google News
// - SEC full-text search: IPO filings, and Form D filings of SPVs named after a company
// - signalSources.ts: our own Attio, job pages, government contracts, bankruptcy courts, merger authorities

import { companies } from "@/lib/companies";
import { AMBIGUOUS, isAboutCompany, newsNameFor, search, SOCIAL_LEAD, SOCIAL_SOURCE } from "@/lib/liveCompanyNews";
import { classifySignal, groupStories, subjectsOf } from "@/lib/signalRules";
import { isAttioConfigured, queryAll, refs, namesFor } from "@/lib/attio";
import { getAllBlocks, siteIdFor } from "@/lib/attioBlocks";
import { isInvestorsEnabled } from "@/lib/attioInvestors";
import { contractSignals, courtSignals, deskSignals, isCompanyItself, jobSignals, regulatorArticles } from "@/lib/signalSources";
import { runAll, wideArticles, wideContracts, wideCourts, wideFilings, wideSignal } from "@/lib/wideSignals";
import sites from "../../data/company-sites.json";
import type { Company } from "@/types/company";
import type { Signal, SignalData, SignalTeam } from "@/types/signal";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AGE_DAYS = 30;
const SEC_DAYS = 90; // filings are rare, so they stay longer
const CACHE_MS = 10 * 60 * 1000;
// How long each search is reused (kept by Next across visits and servers), so a refresh asks Google and SEC for little.
const HOUR = 3600;
const OWN_QUERY = 16; // the biggest companies get a search of their own, or they crowd out the others
const PER_QUERY = 8;
const SEC_COMPANIES = 60; // by valuation, for SPV filings
const SEC_IPO_COMPANIES = 30;
const EVENTS = '("tender offer" OR raises OR funding OR valuation OR IPO OR CEO OR CFO OR acquires OR acquisition OR layoffs OR lawsuit OR contract)';
const WIRES = /^(Business ?Wire|PR ?Newswire|GlobeNewswire)/i;
const SITES: Record<string, string> = sites;

const byValue = [...companies].sort((a, b) => b.valuationUsd - a.valuationUsd);
const chunk = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

const nameList = (list: Company[]) => `(${list.map((c) => `"${newsNameFor(c.id, c.name)}"`).join(" OR ")})`;

// Rare events get a search of their own, or the everyday news crowds them out.
const RARE = '("tender offer" OR "share sale" OR "for sale" OR "strategic alternatives" OR takeover OR bankruptcy OR "chapter 11" OR insolvency OR "winding down" OR "shutting down")';

function newsQueries(): { q: string; keep: number }[] {
  const rest = byValue.slice(OWN_QUERY);
  const withSite = byValue.filter((c) => SITES[c.id]);
  return [
    ...byValue.slice(0, OWN_QUERY).map((c) => `${nameList([c])} ${EVENTS} when:14d`).map((q) => ({ q, keep: HOUR })),
    ...chunk(rest, PER_QUERY).map((g) => `${nameList(g)} ${EVENTS} when:30d`).map((q) => ({ q, keep: 2 * HOUR })),
    ...chunk(byValue, 12).map((g) => `${nameList(g)} ${RARE} when:30d`).map((q) => ({ q, keep: 3 * HOUR })),
    ...chunk(byValue, 10).map((g) => `${nameList(g)} (site:x.com OR site:linkedin.com) ${EVENTS} when:7d`).map((q) => ({ q, keep: 4 * HOUR })),
    ...chunk(withSite, 12).map((g) => `(${g.map((c) => `site:${SITES[c.id]}`).join(" OR ")}) (raises OR funding OR announces OR appoints OR acquires OR partnership OR IPO) when:30d`).map((q) => ({ q, keep: 6 * HOUR })),
  ];
}

async function newsSignals(): Promise<{ results: Signal[]; failed: number }> {
  const [wide, official] = await Promise.all([wideArticles(), regulatorArticles()]); // the wide ones first, not at the same time: Google refuses bursts
  const { results: found, failed } = await runAll(newsQueries().map(({ q, keep }) => () => search(q, keep)), "news search");
  const officialIds = new Set(official.map((a) => a.id));
  const wideIds = new Set([...official, ...wide.results].map((a) => a.id));
  const articles = [...official, ...wide.results, ...found];
  const oldest = Date.now() - MAX_AGE_DAYS * DAY_MS;
  const seen = new Set<string>();
  const signals: Signal[] = [];
  for (const a of articles) {
    const at = Date.parse(a.publishedAt);
    if (at < oldest || at > Date.now() + DAY_MS) continue;
    const social = SOCIAL_SOURCE.test(a.sourceName);
    const headline = social ? a.title.slice(0, SOCIAL_LEAD) : a.title;
    const event = classifySignal(headline);
    if (!event || (social && event.type === "deal")) continue; // posts call everything a partnership
    // On its own site a company often leaves its name out of the headline.
    const own = companies.find((c) => [c.name, newsNameFor(c.id, c.name)].some((n) => a.sourceName === n || a.sourceName === `${n} Newsroom`));
    if (own && event.type === "trouble") continue; // help pages ("Investigating performance...")
    const named = companies
      .filter((c) => isAboutCompany(headline, c.id, c.name))
      .map((c) => {
        const name = newsNameFor(c.id, c.name);
        return { company: c, at: headline.toLowerCase().indexOf(name.toLowerCase()), length: name.length };
      });
    const source = officialIds.has(a.id) ? "gov" : own || WIRES.test(a.sourceName) ? "company" : social ? "social" : "news";
    const subjects = own ? [own] : [...new Set(subjectsOf(event, headline, named))];
    if (subjects.length === 0 && wideIds.has(a.id) && !seen.has(a.id)) {
      seen.add(a.id);
      const other = wideSignal(a, source);
      if (other) signals.push(other);
    }
    for (const c of subjects) {
      const id = `${c.id}:${a.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      signals.push({ id, type: event.type, companyId: c.id, companyName: c.name, stage: "late", title: a.title, url: a.url, sourceName: a.sourceName, source, publishedAt: a.publishedAt, others: [] });
    }
  }
  return { results: signals, failed: failed + wide.failed };
}

type SecHit = { _id: string; _source: { file_date: string; form: string; display_names: string[]; ciks: string[] } };

async function secFilings(company: Company, forms: "D" | "S-1,S-1/A"): Promise<Signal[]> {
  const name = newsNameFor(company.id, company.name);
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const url = new URL("https://efts.sec.gov/LATEST/search-index");
  url.search = new URLSearchParams({ q: "", entityName: name, forms, dateRange: "custom", startdt: day(Date.now() - SEC_DAYS * DAY_MS), enddt: day(Date.now()) }).toString();
  const res = await fetch(url, { next: { revalidate: 6 * HOUR }, headers: { "User-Agent": "Mozilla/5.0 (compatible; market-signals/1.0)" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`SEC responded ${res.status} for ${name}`);
  const hits = ((await res.json()) as { hits?: { hits?: SecHit[] } }).hits?.hits ?? [];

  const filings = new Map<string, Signal>();
  for (const { _id, _source: s } of hits) {
    const accession = _id.split(":")[0];
    const filer = (s.display_names[0] ?? "").replace(/\s*\((CIK|[A-Z., ]+\))[^)]*\)?.*$/, "").trim();
    const at = filer.toLowerCase().search(new RegExp(`\\b${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`));
    if (at < 0 || filings.has(accession)) continue;
    const itself = isCompanyItself(filer, name);
    const isFormD = s.form === "D";
    if (!isFormD && !itself) continue; // someone else's IPO
    filings.set(accession, {
      id: `${company.id}:${accession}`,
      type: isFormD ? (itself ? "funding" : "spv") : "ipo",
      companyId: company.id,
      companyName: company.name,
      stage: "late",
      title: isFormD ? (itself ? `${filer} reported a private fundraise (Form D)` : `New fund filing: ${filer} (Form D)`) : `${filer} filed ${s.form === "S-1" ? "its IPO registration (S-1)" : "an update to its IPO registration (S-1/A)"}`,
      url: `https://www.sec.gov/Archives/edgar/data/${Number(s.ciks[0])}/${accession.replace(/-/g, "")}/${accession}-index.htm`,
      sourceName: "SEC filing",
      source: "sec",
      publishedAt: `${s.file_date}T12:00:00.000Z`,
      others: [],
    });
  }
  return [...filings.values()];
}

/** Interests logged (many have no contact linked, so they are counted, not people) and blocks open, per company, from Attio. Empty without the key. */
async function loadTeam(): Promise<Record<string, SignalTeam>> {
  if (!isAttioConfigured()) return {};
  try {
    const [blocks, interests] = await Promise.all([getAllBlocks(), isInvestorsEnabled() ? queryAll("interests") : []]);
    const assets = await namesFor("companies", new Set(interests.flatMap((i) => refs(i, "asset"))));
    const wanted = new Map<string, number>();
    for (const i of interests) {
      const id = siteIdFor(assets.get(refs(i, "asset")[0] ?? "") ?? "");
      if (!id || i.values.status?.[0]?.status?.title === "Closed Passed") continue;
      wanted.set(id, (wanted.get(id) ?? 0) + 1);
    }
    return Object.fromEntries(
      companies.map((c) => [c.id, { interests: wanted.get(c.id) ?? 0, openBlocks: (blocks.get(c.id) ?? []).filter((b) => b.status === "Available").length }])
    );
  } catch (err) {
    console.warn("[signals] Attio:", (err as Error).message);
    return {};
  }
}

async function load(): Promise<SignalData & { complete: boolean }> {
  // A common word as a name ("Ramp", "Fever") finds unrelated filers.
  const forSec = byValue.filter((c) => !AMBIGUOUS[c.id]).slice(0, SEC_COMPANIES);
  const [news, sec, team, filings, courts, contracts, ...others] = await Promise.all([newsSignals(), runAll([...forSec.map((c) => () => secFilings(c, "D")), ...forSec.slice(0, SEC_IPO_COMPANIES).map((c) => () => secFilings(c, "S-1,S-1/A"))], "SEC"), loadTeam(), wideFilings(), wideCourts(), wideContracts(), deskSignals(), jobSignals(), contractSignals(), courtSignals()]);
  const ours = [...sec.results, ...others.flat()];
  const known = new Set(ours.map((s) => s.url)); // already listed under a directory company
  const wide = [...filings.results, ...courts.results, ...contracts.results].filter((s) => !known.has(s.url));
  return {
    signals: [...groupStories([...news.results, ...ours, ...wide.filter((s) => !s.bulk)]), ...wide.filter((s) => s.bulk)].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    team,
    checkedAt: new Date().toISOString(),
    complete: news.failed + sec.failed <= 3,
  };
}

let cache: { at: number; data: ReturnType<typeof load> } | null = null;

export async function getSignals() {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const entry = { at: Date.now(), data: load() };
    cache = entry;
    entry.data.catch(() => {
      if (cache === entry) cache = null;
    });
  }
  return cache.data;
}
