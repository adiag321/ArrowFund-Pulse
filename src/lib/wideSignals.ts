// Market Signals for every company, not only the ones in the Companies tab: seed startups to IPO candidates.
// Same rules as the rest of the tab (signalRules.ts), but the company's name is read from the headline or filing.
// `bulk` marks lists of filings with little to read (Form D, courts, contracts); the page folds them per day.

import { getArticles } from "@/lib/articles";
import { NOT_AN_ARTICLE, parser, search, SOCIAL_SOURCE } from "@/lib/liveCompanyNews";
import { formatCompactUsd } from "@/lib/pricing";
import { classifySignal } from "@/lib/signalRules";
import type { Article } from "@/types/article";
import type { Signal, SignalStage, SignalType } from "@/types/signal";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR = 3600;
const UA = { "User-Agent": "Mozilla/5.0 (compatible; market-signals/1.0)" };
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const PARALLEL = 3; // Google answers 429 to bigger bursts
const GIVE_UP_AFTER = 6; // refusals (403, 429): asking on only makes them last longer

/** Runs the jobs a few at a time; a failed one is skipped and counted. `pause`: milliseconds each worker waits between jobs. */
export async function runAll<T>(jobs: (() => Promise<T[]>)[], label: string, pause = 0): Promise<{ results: T[]; failed: number }> {
  const results: T[] = [];
  let next = 0;
  let failed = 0;
  let refused = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        try {
          results.push(...(await job().catch(async (err: Error) => {
            if (!/\b5\d\d\b/.test(err.message)) throw err;
            await new Promise((r) => setTimeout(r, 2000));
            return job();
          })));
        } catch (err) {
          failed++;
          console.warn(`[signals] ${label}:`, (err as Error).message);
          if (/\b(403|429)\b/.test((err as Error).message) && ++refused >= GIVE_UP_AFTER && next < jobs.length) {
            failed += jobs.length - next;
            next = jobs.length;
          }
        }
        if (pause > 0) await new Promise((r) => setTimeout(r, pause));
      }
    })
  );
  return { results, failed };
}

/** Early = up to Series A, growth = B and C, late = D onwards or listing. Null when the headline doesn't say. */
export function stageOf(title: string, type: SignalType): SignalStage | null {
  if (/\bseries [d-k]\b|\bpre-?IPO\b|\blate-stage\b|\b(unicorn|decacorn)\b|valu\w+[^.;]{0,25}[$€£][\d.,]+ ?(bn|b|billion|t|trillion)\b|[$€£][\d.,]+ ?(bn|b|billion|t|trillion) valuation/i.test(title)) return "late";
  if (/\bseries [bc]\b|\bgrowth[- ](round|stage|funding|equity)\b/i.test(title)) return "growth";
  if (/\b(pre-?seed|series a|angel (round|funding|investment)|seed[- ](round|funding|financing|stage|investment|extension|capital)|(in|closes?|raises?|oversubscribed|million) seed)\b|\d ?[MK]? seed\b/i.test(title) || (type === "funding" && /\bearly-stage\b/i.test(title))) return "early";
  return type === "ipo" ? "late" : null;
}

// ---- News ----

const STARTUP = '(startup OR "venture-backed" OR "venture capital" OR unicorn)';
const WIDE_QUERIES = [
  '"pre-seed" (raises OR funding OR closes) when:7d',
  '"seed round" OR "seed funding" when:4d',
  '"raises" "seed" startup when:4d',
  '"Series A" (raises OR funding OR closes) when:4d',
  '"Series B" (raises OR funding OR closes) when:7d',
  '"Series C" (raises OR funding OR closes) when:14d',
  '("Series D" OR "Series E" OR "Series F" OR "Series G") (raises OR funding OR closes) when:30d',
  `${STARTUP} raises million when:3d`,
  `${STARTUP} "valuation" (raises OR talks) when:7d`,
  '"growth round" OR "growth funding" OR "pre-IPO round" OR "down round" when:14d',
  `("tender offer" OR "secondary sale" OR "share sale" OR "secondary transaction") ${STARTUP} when:30d`,
  '"files for IPO" OR "confidentially filed" OR "files to go public" OR "plans IPO" when:14d',
  `(IPO OR "going public" OR "direct listing") ${STARTUP} when:14d`,
  `(acquires OR acquisition OR "to acquire") ${STARTUP} when:4d`,
  '(acquires OR "to acquire") ("private equity" OR "portfolio company") when:7d',
  `("for sale" OR "strategic alternatives" OR "exploring a sale" OR takeover) (${STARTUP.slice(1, -1)} OR "private equity") when:30d`,
  `(bankruptcy OR "chapter 11" OR "shutting down" OR "shuts down" OR insolvency OR "winding down") ${STARTUP} when:30d`,
  '"files for bankruptcy" OR "files for chapter 11" when:14d',
  `("new CEO" OR "appoints CEO" OR "names CEO" OR "steps down" OR "new CFO" OR "appoints CFO" OR "names CFO") ${STARTUP} when:14d`,
  "startup (launches OR unveils OR rebrands OR pivots) when:3d",
  `(layoffs OR "lays off" OR lawsuit OR investigation) ${STARTUP} when:14d`,
  `("wins contract" OR "awarded contract" OR "FDA approval" OR "FDA clearance") ${STARTUP} when:14d`,
  `("raises" OR "seed" OR "Series A" OR "Series B") (site:x.com OR site:linkedin.com) startup when:7d`,
  "(raises OR funding OR acquires OR IPO) (site:techcrunch.com OR site:news.crunchbase.com OR site:pitchbook.com OR site:axios.com) when:7d",
  "(raises OR funding OR acquires OR IPO) (site:tech.eu OR site:sifted.eu OR site:eu-startups.com OR site:techinasia.com OR site:inc42.com OR site:entrackr.com) when:7d",
  '("Series A" OR "Series B" OR "seed funding" OR "Series C") (site:businesswire.com OR site:prnewswire.com OR site:globenewswire.com) when:7d',
];

// "Raises $2M" is also said of charities, schools, towns and campaigns.
const NOT_A_BUSINESS = /\b(charit\w+|fundrais\w+|donat\w+|nonprofit|non-profit|school|university|campaign|candidate|senat\w+|congress\w*|governor|mayor|church|hospital foundation|gofundme|for (cancer|victims|families|kids|children)|minimum wage|interest rates?|tax(es)?|bail|bond (sale|offering)|home for sale|house for sale|horses?|football|soccer|NFL|NBA|MLB|NHL|coach|quarterback|movie|film|album)\b/i;

// Republishes years-old stories with today's date.
export const BAD_SOURCES = /^(TechPana|Instagram|Facebook)$/i;
// South Korean companies are left out of the market-wide list (not of the look-up, the directory or the Attio companies).
export const isKorean = (title: string, source: string) =>
  /\p{Script=Hangul}/u.test(title + source) || /\b(Seoul|South Korean?|Korean?|KRW|Busan|KOSDAQ|KOSPI)\b|\b(billion|million|trillion) won\b/i.test(title) || /korea|chosun|wowtale|yonhap|joongang|\bKED\b|\baju\b|platum|maeil|hankyung/i.test(source);
const NOT_A_STORY = /press releases$|\byear in review\b|\bbreaking news and\b|\bmarketplace Clarity\b/i;
// The Justice Department mostly reports crimes by people; keep what is about companies.
const COMPANY_CASE = /\b(antitrust|merger|anticompetitive|false claims|bankruptcy|inc|llc|corp|corporation|company|companies|group|bank|recalled)\b/i;

// In Title Case headlines everything is capitalized, so a verb or filler word ends the name.
const NAME_ENDS = /\s(?:Files?|Filed|Plans?|Completes?|Confirms?|Announces?|Reports?|Reportedly|Raises?|Closes?|Secures?|Lands?|Launche?s?|Receives?|Enters?|Agrees?|Sets?|Seeks?|Eyes?|Says?|Gets?|Wins?|Hits?|Shares?|Stock|Founder|Co-?founder|CEO|CFO|President|Amid|After|As|For|To|In|With|Is|Are|Has|Will|Moves?|Nears?|Considers?|Weighs?|Explores?|Upsizes|Extends?|Expands?|Joins?|Becomes?)\b.*$/;
const NOT_A_NAME = /^(series [a-k]|cash|rs\.?|business|government|commission|britain|private equity|[\d.,]+ ?(bn|b|m|mn|k|million|billion)?)$|\b(private equity|startups?|amid|reported|office head|department)$/i;

const GENERIC = new Set("a an the ai startup startups fintech biotech healthtech edtech proptech insurtech climate cleantech deeptech medtech agritech crypto web3 saas b2b tech robotics cybersecurity defense defence space quantum company firm maker platform provider unicorn exclusive report breaking news indian us uk european israeli german french chinese nigerian canadian based backed yc former ex how why new and with by from in on at of for to its this update global software energy health data chip semiconductor drone ev legal logistics infrastructure pharma therapeutics-focused".split(" "));
const FILLER = /\b(reportedly|officially|quietly|successfully|just|also|has|have|is|are|to|will|may|could|in talks|said|announces?|closes?|completes?|today|again|now|formally|ceo|cfo|founder|co-?founder|chief|executive|of|the)\b\s*$/i;

/** The company a headline is about: the run of capitalized words closest before the event. "" when unclear. */
export function nameIn(title: string, start: number): string {
  let lead = title.slice(0, start).split(/[:;|]|\s[-–—]\s/).pop()!.replace(/\([^)]*\)/g, " ").replace(/,[^,]*,?\s*$/, (m) => (/^,\s*$/.test(m) ? "" : m.length > 60 ? "" : m)).trim();
  // "Acme, a maker of robots, raises": the name is before the first comma.
  const aside = /^([^,]{2,40}), (?:a|an|the|which|maker|backed|founded)\b/i.exec(lead);
  if (aside) lead = aside[1];
  for (let before = ""; before !== lead; ) {
    before = lead;
    lead = lead.replace(FILLER, "").replace(/[\s,'’"“”‘]+$/, "");
  }
  lead = lead.replace(NAME_ENDS, "");
  const run = /(?:(?:[\p{Lu}\d][\p{L}\p{N}.&'’+-]*|[a-z]+[A-Z][\w]*|&|of|de)\s+){0,4}(?:[\p{Lu}\d][\p{L}\p{N}.&'’+!-]*|[a-z]+[A-Z][\w]*)$/u.exec(lead)?.[0] ?? "";
  const words = run.split(/\s+/);
  while (words.length > 0 && (GENERIC.has(words[0].toLowerCase().replace(/['’]s$/, "")) || /-(based|backed|focused|powered|founded|led)$/i.test(words[0]) || /^(\d+|&|of|de)$/.test(words[0]))) words.shift();
  // After a place, trade or nationality the last generic word separates it from the name: "Berlin Fintech Acme".
  const last = words.findLastIndex((w, i) => i < words.length - 1 && /^(startup|company|firm|maker|platform|provider|unicorn|fintech|biotech|healthtech|[\w-]+-(based|backed|founded|led))$/i.test(w));
  const name = words.slice(last + 1).join(" ").replace(/['’]s$/, "");
  return name.length >= 2 && !NOT_A_NAME.test(name) && !GENERIC.has(name.toLowerCase()) ? name : "";
}

const outside = (name: string, s: Omit<Signal, "id" | "companyId" | "companyName" | "others" | "stage"> & { stage?: SignalStage | null }, key: string): Signal => ({ stage: null, ...s, id: `x:${key}`, companyId: null, companyName: name, others: [] });

/** Headlines from the wide searches and the News tab, before any company is matched. */
export async function wideArticles(): Promise<{ results: Article[]; failed: number }> {
  const [found, tab] = await Promise.all([runAll(WIDE_QUERIES.map((q) => () => search(q, 2 * HOUR)), "wide search"), getArticles().catch(() => [])]);
  return { results: [...found.results, ...tab], failed: found.failed };
}

/** Companies the team follows in Attio that have no page here, searched by name. The names stay on the server. */
export async function trackedSignals(names: string[]): Promise<{ results: Signal[]; failed: number }> {
  const groups = Array.from({ length: Math.ceil(names.length / 10) }, (_, i) => names.slice(i * 10, (i + 1) * 10));
  const byKey = new Map(names.map((n) => [n.toLowerCase(), n]));
  const { results, failed } = await runAll(
    groups.map((g) => () => search(`(${g.map((n) => `"${n.replace(/"/g, "")}"`).join(" OR ")}) (raises OR funding OR valuation OR IPO OR "tender offer" OR acquires OR CEO OR layoffs OR lawsuit OR bankruptcy OR launches) when:30d`, 3 * HOUR)),
    "Attio companies"
  );
  // Many are everyday words ("Atoms", "Candle"), so the headline must have the name right where the company belongs.
  const signals = results.flatMap((a) => {
    const s = wideSignal(a, "news");
    const name = s && byKey.get(s.companyName.toLowerCase());
    return s && name && Date.parse(s.publishedAt) > Date.now() - 30 * DAY_MS ? [{ ...s, companyName: name }] : [];
  });
  return { results: signals, failed };
}

/** A headline that is not about a directory company. */
export function wideSignal(a: Article, source: Signal["source"]): Signal | null {
  if (BAD_SOURCES.test(a.sourceName) || NOT_A_STORY.test(a.title) || NOT_AN_ARTICLE.test(a.title) || NOT_A_BUSINESS.test(a.title)) return null;
  const social = SOCIAL_SOURCE.test(a.sourceName);
  const event = classifySignal(social ? a.title.slice(0, 120) : a.title);
  if (!event || (social && event.type !== "funding")) return null;
  if (source === "gov" && event.type !== "ma" && !COMPANY_CASE.test(a.title)) return null;
  if (event.type === "product" && /\b(grants?|ministry|minister|MeitY|PM|government|govt|incentives?|scheme|pradesh|programme?|challenge)\b/i.test(a.title)) return null; // public programmes
  const person = event.type === "leadership" && /^(appointed|named|hired|promoted)/i.test(a.title.slice(event.start)); // "Jane Doe appointed CEO of..."
  const inquiry = /^(.{3,90}?) merger inquiry$/i.exec(a.title);
  return outside(inquiry ? inquiry[1] : person ? "" : nameIn(a.title, event.start), { type: event.type, title: a.title, url: a.url, sourceName: a.sourceName, source, publishedAt: a.publishedAt, stage: stageOf(a.title, event.type) }, a.id);
}

// ---- SEC: every new Form D (private fundraises and SPVs) and IPO registration ----

export const SEC_PAUSE = 600; // SEC allows 10 requests a second and blocks for a while above that
const FORM_D_PAGES = 20; // of 100, newest first: a week or more
type SecHit = { _id: string; _source: { file_date: string; form: string; display_names: string[]; ciks: string[]; items?: string[]; sics?: string[]; biz_locations?: string[] } };

async function secPage(forms: string, days: number, from: number): Promise<SecHit[]> {
  const url = new URL("https://efts.sec.gov/LATEST/search-index");
  url.search = new URLSearchParams({ q: "", forms, dateRange: "custom", startdt: day(Date.now() - days * DAY_MS), enddt: day(Date.now()), from: String(from) }).toString();
  const res = await fetch(url, { cache: "no-store", headers: UA, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`SEC responded ${res.status}`);
  return ((await res.json()) as { hits?: { hits?: SecHit[] } }).hits?.hits ?? [];
}

const PROPERTY = /\b(real estate|realty|REIT|propert(y|ies)|apartments?|housing|land|mortgage|lending|storage|hotel|multifamily|oil|gas|drilling|royalt\w+|minerals?)\b/i;

/** The requests are not saved one by one: the caller saves the whole result (secSignals in marketSignals.ts). */
export async function wideFilings(): Promise<{ results: Signal[]; failed: number }> {
  const pages = Array.from({ length: FORM_D_PAGES }, (_, i) => () => secPage("D", 14, i * 100));
  const { results: hits, failed } = await runAll([() => secPage("S-1,F-1", 60, 0), () => secPage("S-1,F-1", 60, 100), ...pages], "SEC", SEC_PAUSE);
  const seen = new Set<string>();
  const results = hits.flatMap(({ _id, _source: s }) => {
    const accession = _id.split(":")[0];
    const filer = (s.display_names[0] ?? "").replace(/\s*\((CIK|[A-Z0-9., -]+\)).*$/, "").trim();
    const key = `${filer}:${s.form}`;
    if (/\bSeoul\b/i.test(s.biz_locations?.join() ?? "")) return [];
    if (!filer || seen.has(key) || seen.has(accession)) return [];
    const url = `https://www.sec.gov/Archives/edgar/data/${Number(s.ciks[0])}/${accession.replace(/-/g, "")}/${accession}-index.htm`;
    const common = { url, sourceName: "SEC filing", source: "sec" as const, publishedAt: `${s.file_date}T12:00:00.000Z` };
    const place = s.biz_locations?.[0] ? `, ${s.biz_locations[0]}` : "";
    const add = (x: Pick<Signal, "type" | "title"> & { stage?: SignalStage; bulk?: boolean }) => {
      seen.add(key).add(accession);
      return [outside(filer, { ...common, ...x }, accession)];
    };
    if (s.form !== "D") {
      if (!/^[SF]-1$/.test(s.form)) return [];
      return add({ type: "ipo", title: `${filer} filed to sell shares to the public (${s.form}${s.sics?.includes("6770") ? ", blank-check company" : ""})`, stage: "late" });
    }
    const isFund = s.items?.some((i) => i.startsWith("3C")) ?? false; // claims an investment-company exemption
    if (/\bSPV\b|\ba series of\b|\bco-?invest/i.test(filer) && !PROPERTY.test(filer)) return add({ type: "spv", title: `${filer}${place}`, bulk: true });
    if (!isFund && /\b(inc|corp|corporation|pbc)\b\.?$/i.test(filer) && !PROPERTY.test(filer)) return add({ type: "funding", title: `${filer}${place}`, bulk: true });
    return []; // property deals and ordinary funds
  });
  return { results, failed };
}

// ---- Bankruptcy courts: every company that filed for chapter 11 ----

const COURT_DAYS = 10;

export async function wideCourts(): Promise<{ results: Signal[]; failed: number }> {
  // One day per request: the feed gives only the first 20 cases and has no pages.
  const jobs = Array.from({ length: COURT_DAYS }, (_, i) => async () => {
    const date = day(Date.now() - i * DAY_MS);
    const url = new URL("https://www.courtlistener.com/feed/search/");
    url.search = new URLSearchParams({ type: "r", q: `chapter:11 AND dateFiled:[${date} TO ${date}] AND caseName:(Inc OR Corp OR Corporation OR Holdings OR LLC OR Ltd)`, order_by: "dateFiled desc" }).toString();
    const res = await fetch(url, { next: { revalidate: (i < 3 ? 6 : 24) * HOUR }, headers: UA, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`courtlistener.com responded ${res.status}`);
    return (await parser.parseString(await res.text())).items.flatMap((item) => {
      const debtor = (item.title ?? "").split(/ and | v\. /)[0].trim();
      if (!debtor || !item.link) return [];
      return [outside(debtor, { type: "bankruptcy", title: debtor, url: item.link, sourceName: "US bankruptcy court", source: "court", publishedAt: `${date}T12:00:00.000Z`, bulk: true }, `court:${debtor}`)];
    });
  });
  const { results, failed } = await runAll(jobs, "courts");
  return { results: [...new Map(results.map((s) => [s.id, s])).values()], failed };
}

// ---- US government contracts of $10M or more, to anyone ----

type Award = { "Recipient Name": string; "Award Amount": number; Description: string | null; "Awarding Sub Agency": string; "Base Obligation Date": string; generated_internal_id: string };

export async function wideContracts(): Promise<{ results: Signal[]; failed: number }> {
  return runAll(
    [
      async () => {
        const res = await fetch("https://api.usaspending.gov/api/v2/search/spending_by_award/", {
          method: "POST",
          next: { revalidate: 12 * HOUR },
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify({
            filters: { award_type_codes: ["A", "B", "C", "D"], time_period: [{ start_date: day(Date.now() - 30 * DAY_MS), end_date: day(Date.now()), date_type: "new_awards_only" }] },
            fields: ["Recipient Name", "Award Amount", "Description", "Awarding Sub Agency", "Base Obligation Date", "generated_internal_id"],
            sort: "Award Amount",
            order: "desc",
            limit: 100,
            page: 1,
          }),
        });
        if (!res.ok) throw new Error(`usaspending.gov responded ${res.status}`);
        return ((await res.json()) as { results: Award[] }).results
          .filter((a) => a["Award Amount"] >= 10_000_000)
          .map((a) => {
            const name = a["Recipient Name"];
            return outside(name, { type: "deal", title: `${name}: ${formatCompactUsd(a["Award Amount"])} from ${a["Awarding Sub Agency"]}`, url: `https://www.usaspending.gov/award/${a.generated_internal_id}`, sourceName: "USAspending.gov", source: "gov", publishedAt: `${a["Base Obligation Date"]}T12:00:00.000Z`, bulk: true }, a.generated_internal_id);
          });
      },
    ],
    "contracts"
  );
}
