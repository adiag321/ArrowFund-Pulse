// Market Signals tab: events (tender offers, rounds, IPO steps, CEO changes...) for the companies in the
// directory and, through wideSignals.ts, for any other company, read live and cached by /api/signals. Display-only, like liveCompanyNews: nothing here is
// written to Blob or changes a company's numbers. Sources:
// - Google News: press, plus the X and LinkedIn posts it indexes (neither site offers free access)
// - the companies' own sites and press-release wires, also through Google News
// - SEC full-text search: IPO filings, and Form D filings of SPVs named after a company
// - signalSources.ts: job pages, government contracts, bankruptcy courts, merger authorities

import { companies } from "@/lib/companies";
import { lookUp } from "@/lib/companyLookup";
import { AMBIGUOUS, isAboutCompany, newsNameFor, search, SOCIAL_LEAD, SOCIAL_SOURCE } from "@/lib/liveCompanyNews";
import { classifySignal, groupStories, subjectsOf } from "@/lib/signalRules";
import { isAttioConfigured, queryAll, refs, namesFor } from "@/lib/attio";
import { getAllBlocks, OFF_SITE, siteIdFor } from "@/lib/attioBlocks";
import { isInvestorsEnabled } from "@/lib/attioInvestors";
import { unstable_cache } from "next/cache";
import { contractSignals, courtSignals, lawsuitSignals, isCompanyItself, jobSignals, regulatorArticles } from "@/lib/signalSources";
import { isNoise, onlyRelevant } from "@/lib/signalImportance";
import { BAD_SOURCES, isKorean, runAll, SEC_PAUSE, trackedSignals, wideArticles, wideCourts, wideFilings, wideSignal } from "@/lib/wideSignals";
import sites from "../../data/company-sites.json";
import type { Company } from "@/types/company";
import type { Signal, SignalData } from "@/types/signal";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AGE_DAYS = 30;
const SEC_DAYS = 90; // filings are rare, so they stay longer
// How long each search is reused (kept by Next across visits and servers), so a refresh asks Google and SEC for little.
const HOUR = 3600;
const OWN_QUERY = 16; // the biggest companies get a search of their own, or they crowd out the others
const PER_QUERY = 8;
const CACHE_MS = 10 * 60 * 1000;
const SEC_COMPANIES = 60; // by valuation, for SPV filings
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

// Early-stage companies the team asked for that are neither here nor in Attio. This repo is public.
const EARLY_STAGE = ["Napster", "Spine", "RouterSpace", "Automarine"];
const SPINE = /joinspine|Y Combinator|\bYC\b|\bPEO\b|\bpayroll\b/i; // joinspine.ai: most other headlines with the word are about backs

/** Each gets the full search of the search box: in a search shared by ten names their few stories are missed. One after the other, for Google. */
async function earlyStageSignals(): Promise<{ results: Signal[]; failed: number }> {
  const results: Signal[] = [];
  let failed = 0;
  for (const name of EARLY_STAGE) {
    try {
      const { signals, complete } = await lookUp(name);
      results.push(...signals.filter((s) => Date.parse(s.publishedAt) > Date.now() - MAX_AGE_DAYS * DAY_MS && (name !== "Spine" || SPINE.test(s.title))));
      if (!complete) failed = 1;
    } catch (err) {
      console.warn(`[signals] ${name}:`, (err as Error).message);
      failed = 1;
    }
  }
  return { results, failed };
}

/** Names of the companies with blocks or interests in Attio but no page here. */
async function trackedNames(): Promise<string[]> {
  if (!isAttioConfigured()) return [];
  try {
    const [blocks, interests] = await Promise.all([getAllBlocks(), isInvestorsEnabled() ? queryAll("interests") : []]);
    const assets = await namesFor("companies", new Set(interests.flatMap((i) => refs(i, "asset"))));
    const names = [...[...blocks.keys()].filter((k) => k.startsWith(OFF_SITE)).map((k) => k.slice(OFF_SITE.length)), ...[...assets.values()].filter((n) => !siteIdFor(n))];
    return [...new Set(names.map((n) => n.replace(/\s*\(.*\)\s*$/, "").trim()))].filter((n) => n.length > 1).sort();
  } catch (err) {
    console.warn("[signals] Attio companies:", (err as Error).message);
    return [];
  }
}

async function newsSignals(): Promise<{ results: Signal[]; failed: number }> {
  const [wide, official] = await Promise.all([wideArticles(), regulatorArticles()]); // the wide ones first, not at the same time: Google refuses bursts
  const { results: found, failed } = await runAll(newsQueries().map(({ q, keep }) => () => search(q, keep)), "news search");
  const attio = await trackedSignals(await trackedNames());
  const early = await earlyStageSignals();
  const tracked = { results: [...early.results, ...attio.results], failed: early.failed + attio.failed };
  const officialIds = new Set(official.map((a) => a.id));
  const wideIds = new Set([...official, ...wide.results].map((a) => a.id));
  const articles = [...official, ...wide.results, ...found];
  const oldest = Date.now() - MAX_AGE_DAYS * DAY_MS;
  const seen = new Set<string>();
  const signals: Signal[] = [];
  for (const a of articles) {
    const at = Date.parse(a.publishedAt);
    if (at < oldest || at > Date.now() + DAY_MS || BAD_SOURCES.test(a.sourceName) || isNoise(a.title)) continue;
    const social = SOCIAL_SOURCE.test(a.sourceName);
    const headline = social ? a.title.slice(0, SOCIAL_LEAD) : a.title;
    const event = classifySignal(headline);
    if (!event || (social && (event.type === "deal" || event.type === "pivot"))) continue; // posts call everything a partnership
    // On its own site a company often leaves its name out of the headline. (TradingView publishes news about everyone.)
    const own = companies.find((c) => c.id !== "tradingview" && [c.name, newsNameFor(c.id, c.name)].some((n) => a.sourceName === n || a.sourceName === `${n} Newsroom`));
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
      const other = isKorean(a.title, a.sourceName) ? null : wideSignal(a, source);
      if (other && other.type !== "pivot") signals.push(other); // for companies nobody here follows, a new direction is only noise
    }
    for (const c of subjects) {
      const id = `${c.id}:${a.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      signals.push({ id, type: event.type, companyId: c.id, companyName: c.name, stage: "late", title: a.title, url: a.url, sourceName: a.sourceName, source, publishedAt: a.publishedAt, others: [] });
    }
  }
  const have = new Set(signals.map((s) => s.url));
  const all = [...signals, ...tracked.results.filter((s) => !have.has(s.url))];
  return { results: onlyRelevant(all, new Set(tracked.results.map((s) => s.id))), failed: failed + wide.failed + tracked.failed };
}

type SecHit = { _id: string; _source: { file_date: string; form: string; display_names: string[]; ciks: string[] } };

async function secFilings(company: Company): Promise<Signal[]> {
  const name = newsNameFor(company.id, company.name);
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const url = new URL("https://efts.sec.gov/LATEST/search-index");
  url.search = new URLSearchParams({ q: "", entityName: name, forms: "D", dateRange: "custom", startdt: day(Date.now() - SEC_DAYS * DAY_MS), enddt: day(Date.now()) }).toString();
  const res = await fetch(url, { cache: "no-store", headers: { "User-Agent": "Mozilla/5.0 (compatible; market-signals/1.0)" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`SEC responded ${res.status} for ${name}`);
  const hits = ((await res.json()) as { hits?: { hits?: SecHit[] } }).hits?.hits ?? [];

  const filings = new Map<string, Signal>();
  for (const { _id, _source: s } of hits) {
    const accession = _id.split(":")[0];
    const filer = (s.display_names[0] ?? "").replace(/\s*\((CIK|[A-Z., ]+\))[^)]*\)?.*$/, "").trim();
    const at = filer.toLowerCase().search(new RegExp(`\\b${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`));
    if (at < 0 || filings.has(accession)) continue;
    const itself = isCompanyItself(filer, name);
    filings.set(accession, {
      id: `${company.id}:${accession}`,
      type: itself ? "funding" : "spv",
      companyId: company.id,
      companyName: company.name,
      stage: "late",
      title: itself ? `${filer} reported a private fundraise (Form D)` : `New fund filing: ${filer} (Form D)`,
      url: `https://www.sec.gov/Archives/edgar/data/${Number(s.ciks[0])}/${accession.replace(/-/g, "")}/${accession}-index.htm`,
      sourceName: "SEC filing",
      source: "sec",
      publishedAt: `${s.file_date}T12:00:00.000Z`,
      others: [],
    });
  }
  return [...filings.values()];
}

// All of SEC as one saved result, six hours: few enough requests, slow enough, that SEC doesn't refuse them. When it does
// refuse, this throws, and Next keeps the last good result.
const secFresh = unstable_cache(
  async (): Promise<Signal[]> => {
    // A common word as a name ("Ramp", "Fever") finds unrelated filers.
    const forSec = byValue.filter((c) => !AMBIGUOUS[c.id]).slice(0, SEC_COMPANIES);
    const all = await wideFilings();
    if (all.failed > 3) throw new Error(`${all.failed} SEC lists failed`);
    const own = await runAll(forSec.map((c) => () => secFilings(c)), "SEC", SEC_PAUSE);
    if (own.failed > 10) throw new Error(`${own.failed} SEC searches failed`);
    const known = new Set(own.results.map((s) => s.url));
    const rest = all.results.filter((s) => !known.has(s.url)).map((s) => {
      const c = s.type === "ipo" && companies.find((c) => isCompanyItself(s.companyName, newsNameFor(c.id, c.name)));
      return c ? { ...s, companyId: c.id, companyName: c.name } : s;
    });
    return [...own.results, ...rest];
  },
  ["signals-sec-3"],
  { revalidate: 6 * HOUR }
);
async function secSignals(): Promise<{ results: Signal[]; failed: number }> {
  try {
    return { results: await secFresh(), failed: 0 };
  } catch (err) {
    console.warn("[signals] SEC:", (err as Error).message);
    return { results: [], failed: 10 };
  }
}

async function load(): Promise<SignalData & { complete: boolean }> {
  const [news, sec, courts, ...others] = await Promise.all([newsSignals(), secSignals(), wideCourts(), jobSignals(), contractSignals(), courtSignals(), lawsuitSignals()]);
  const ours = others.flat();
  const known = new Set(ours.map((s) => s.url)); // already listed under a directory company
  const wide = [...sec.results, ...courts.results].filter((s) => !known.has(s.url));
  return {
    signals: [...groupStories([...news.results, ...ours, ...wide.filter((s) => !s.bulk)]), ...wide.filter((s) => s.bulk)].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    checkedAt: new Date().toISOString(),
    complete: news.failed + sec.failed <= 3,
  };
}

// Not wrapped in unstable_cache: inside it Next skips every saved answer, and each refresh would ask all sources again.
// The CDN (route.ts) keeps the ready copy for visitors.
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
