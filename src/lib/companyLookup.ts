// Everything about one company by name, whether or not we follow it: typed into the Market Signals search box.
// Goes back 12 months, where the tab itself shows what is new across the whole market.

import { companies } from "@/lib/companies";
import { isAboutCompany, newsNameFor, NOT_AN_ARTICLE, parser, search, SOCIAL_LEAD, SOCIAL_SOURCE } from "@/lib/liveCompanyNews";
import { escapeRegex } from "@/lib/newsFetcher";
import { formatCompactUsd } from "@/lib/pricing";
import { classifySignal, groupStories, subjectsOf } from "@/lib/signalRules";
import { BAD_SOURCES, runAll, stageOf } from "@/lib/wideSignals";
import type { Signal } from "@/types/signal";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR = 3600;
const DAYS = 365;
const UA = { "User-Agent": "Mozilla/5.0 (compatible; market-signals/1.0)" };
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// Filings may still be under an earlier name.
const FORMER_NAMES: Record<string, string> = { napster: "Infinite Reality" };

type Found = Pick<Signal, "type" | "title" | "url" | "sourceName" | "source" | "publishedAt"> & { key: string };

async function getJson<T>(url: string | URL, init: RequestInit, label: string): Promise<T> {
  const res = await fetch(url, { ...init, next: { revalidate: 6 * HOUR }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${label} responded ${res.status}`);
  return res.json();
}

export async function lookUp(typed: string): Promise<{ signals: Signal[]; complete: boolean }> {
  const wanted = typed.toLowerCase();
  const company = companies.find((c) => [c.name, newsNameFor(c.id, c.name)].some((n) => n.toLowerCase() === wanted));
  const name = company ? newsNameFor(company.id, company.name) : typed;
  const names = [name, FORMER_NAMES[wanted]].filter(Boolean);
  const whole = (n: string) => new RegExp(`(?<![\\p{L}\\p{N}-])${escapeRegex(n)}(?![\\p{L}\\p{N}])`, "iu");
  const starts = (legal: string) => names.some((n) => new RegExp(`^${escapeRegex(n)}(?![\\p{L}\\p{N}])`, "iu").test(legal));
  const since = day(Date.now() - DAYS * DAY_MS);
  const today = day(Date.now());

  const news = async (q: string): Promise<Found[]> =>
    (await search(q, HOUR)).flatMap((a): Found[] => {
      const social = SOCIAL_SOURCE.test(a.sourceName);
      const headline = social ? a.title.slice(0, SOCIAL_LEAD) : a.title;
      const at = headline.search(whole(name));
      if (at < 0 || BAD_SOURCES.test(a.sourceName) || NOT_AN_ARTICLE.test(a.title) || (company && !isAboutCompany(headline, company.id, company.name))) return [];
      const event = classifySignal(headline);
      const isSubject = event && subjectsOf(event, headline, [{ company: name, at, length: name.length }]).length > 0;
      if (!event || !isSubject) return []; // names it in passing, or nothing that moves a deal
      return [{ key: a.id, type: event.type, title: a.title, url: a.url, sourceName: a.sourceName, source: social ? "social" : "news", publishedAt: a.publishedAt }];
    });

  type SecHit = { _id: string; _source: { file_date: string; form: string; display_names: string[]; ciks: string[] } };
  const sec = async (n: string): Promise<Found[]> => {
    const url = new URL("https://efts.sec.gov/LATEST/search-index");
    url.search = new URLSearchParams({ q: "", entityName: n, dateRange: "custom", startdt: day(Date.now() - 2 * DAYS * DAY_MS), enddt: today }).toString();
    const data = await getJson<{ hits?: { hits?: SecHit[] } }>(url, { headers: UA }, "SEC");
    return (data.hits?.hits ?? []).flatMap(({ _id, _source: s }): Found[] => {
      const filer = (s.display_names.find((d) => whole(n).test(d)) ?? "").replace(/\s*\((CIK|[A-Z0-9., -]+\)).*$/, "").trim();
      if (!filer) return [];
      const accession = _id.split(":")[0];
      if (!/^(D(\/A)?|[SF]-1.*|SC (TO|13E).*)$/.test(s.form)) return []; // routine reports
      const formD = /^D(\/A)?$/.test(s.form);
      const type = formD ? (starts(filer) && !/\b(SPV|fund|series|LP|L\.P\.)\b/i.test(filer) ? "funding" : "spv") : /^[SF]-1/.test(s.form) ? "ipo" : "tender";
      const what = formD ? "reported a private raise (Form D)" : `filed a form ${s.form}`;
      return [{ key: accession, type, title: `${filer} ${what}`, url: `https://www.sec.gov/Archives/edgar/data/${Number(s.ciks[0])}/${accession.replace(/-/g, "")}/${accession}-index.htm`, sourceName: "SEC filing", source: "sec", publishedAt: `${s.file_date}T12:00:00.000Z` }];
    });
  };

  const courts = async (): Promise<Found[]> => {
    const url = new URL("https://www.courtlistener.com/feed/search/");
    url.search = new URLSearchParams({ type: "r", q: `caseName:(${names.map((n) => `"${n.replace(/"/g, "")}"`).join(" OR ")}) AND dateFiled:[${since} TO *]`, order_by: "dateFiled desc" }).toString();
    const res = await fetch(url, { next: { revalidate: 6 * HOUR }, headers: UA, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`courtlistener.com responded ${res.status}`);
    const cases = new Map<string, Found>(); // newest entry of each case
    for (const item of (await parser.parseString(await res.text())).items) {
      const title = item.title?.trim() ?? "";
      const docket = item.link?.match(/\/docket\/(\d+)\//)?.[1];
      if (!docket || !item.link || !item.isoDate || cases.has(docket) || !title.split(/ v\. | and /).some(starts)) continue;
      const court = (item as { author?: string }).author ?? "US court";
      const bankrupt = /bankruptcy/i.test(court) && !/ v\. /.test(title);
      cases.set(docket, { key: docket, type: bankrupt ? "bankruptcy" : "trouble", title: `${bankrupt ? "Bankruptcy court case" : "Court case"}: ${title}`, url: item.link, sourceName: court, source: "court", publishedAt: item.isoDate });
    }
    return [...cases.values()];
  };

  type Award = { "Recipient Name": string; "Award Amount": number; "Awarding Sub Agency": string; "Base Obligation Date": string; generated_internal_id: string };
  const contracts = async (): Promise<Found[]> => {
    const body = JSON.stringify({
      filters: { recipient_search_text: names, award_type_codes: ["A", "B", "C", "D"], time_period: [{ start_date: since, end_date: today, date_type: "new_awards_only" }] },
      fields: ["Recipient Name", "Award Amount", "Awarding Sub Agency", "Base Obligation Date", "generated_internal_id"],
      sort: "Award Amount", order: "desc", limit: 20, page: 1,
    });
    const data = await getJson<{ results: Award[] }>("https://api.usaspending.gov/api/v2/search/spending_by_award/", { method: "POST", headers: { "Content-Type": "application/json" }, body }, "usaspending.gov");
    return data.results
      .filter((a) => starts(a["Recipient Name"]) && a["Award Amount"] > 0)
      .map((a) => ({ key: a.generated_internal_id, type: "deal", title: `${a["Recipient Name"]} won a ${formatCompactUsd(a["Award Amount"])} contract from ${a["Awarding Sub Agency"]}`, url: `https://www.usaspending.gov/award/${a.generated_internal_id}`, sourceName: "USAspending.gov", source: "gov", publishedAt: `${a["Base Obligation Date"]}T12:00:00.000Z` }));
  };

  const q = `"${name.replace(/"/g, "")}"`;
  const { results, failed } = await runAll<Found>(
    [
      () => news(`${q} when:60d`),
      () => news(`${q} (raises OR funding OR valuation OR IPO OR acquires OR acquisition OR "tender offer" OR "for sale" OR takeover OR merger) when:1y`),
      () => news(`${q} (CEO OR CFO OR layoffs OR lawsuit OR sued OR fraud OR bankruptcy OR "shuts down" OR partnership OR pivot OR rebrands) when:1y`),
      () => news(`${q} (site:x.com OR site:linkedin.com) (raises OR funding OR acquires OR CEO OR lawsuit) when:60d`),
      ...names.map((n) => () => sec(n)),
      courts,
      contracts,
    ],
    `look-up "${name}"`
  );
  const signals = [...new Map(results.map((f) => [f.key, f])).values()].map(({ key, ...f }): Signal => ({
    ...f,
    id: `look:${key}`,
    companyId: company?.id ?? null,
    companyName: company?.name ?? typed,
    stage: company ? "late" : stageOf(f.title, f.type),
    others: [],
  }));
  return { signals: groupStories(signals), complete: failed === 0 };
}
