// The Market Signals sources that are not news: our own Attio, company job pages, US government
// contracts, bankruptcy courts and merger authorities. All free and public (except Attio). Each one
// fails on its own: a source that is down is logged and left out, the rest still show.

import { unstable_cache } from "next/cache";
import { companies } from "@/lib/companies";
import { AMBIGUOUS, newsNameFor, parser } from "@/lib/liveCompanyNews";
import { toArticle } from "@/lib/newsFetcher";
import { isAttioConfigured, namesFor, queryAll, refs } from "@/lib/attio";
import { getAllBlocks, OFF_SITE, siteIdFor } from "@/lib/attioBlocks";
import { isInvestorsEnabled } from "@/lib/attioInvestors";
import { formatCompactUsd } from "@/lib/pricing";
import { runAll } from "@/lib/wideSignals";
import boards from "../../data/company-job-boards.json";
import type { Article } from "@/types/article";
import type { Company } from "@/types/company";
import type { Signal } from "@/types/signal";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR = 3600;
const UA = { "User-Agent": "Mozilla/5.0 (compatible; market-signals/1.0)" };
const byId = new Map(companies.map((c) => [c.id, c]));
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const LEGAL_WORDS = /^(\W*\b(inc|corp|corporation|pbc|llc|ltd|limited|lp|holdings?|systems|labs?|technology|technologies|group|co|company|industries|unlimited|federal|space|us|usa|texas|delaware)\b\W*)*\W*$/i;
/** "SHIELD AI INC" is Shield AI; "Shield AI II - IC LLC" or "Alivia Plenty" is someone else. */
export const isCompanyItself = (legalName: string, name: string) =>
  legalName.toLowerCase().startsWith(name.toLowerCase()) && !/^\w/.test(legalName.slice(name.length)) && LEGAL_WORDS.test(legalName.slice(name.length));

const signal = (c: Company, s: Pick<Signal, "type" | "title" | "url" | "sourceName" | "source" | "publishedAt">, key: string): Signal => ({
  id: `${c.id}:${key}`,
  companyId: c.id,
  companyName: c.name,
  stage: "late",
  others: [],
  ...s,
});

async function orEmpty<T>(label: string, run: () => Promise<T[]>): Promise<T[]> {
  try {
    return await run();
  } catch (err) {
    console.warn(`[signals] ${label}:`, (err as Error).message);
    return [];
  }
}

// ---- Attio: what changed on our own desk ----

const DESK_DAYS = 14;
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)];

export const deskSignals = () =>
  orEmpty("Attio desk", async () => {
    if (!isAttioConfigured()) return [];
    const [blocks, interests] = await Promise.all([getAllBlocks(), isInvestorsEnabled() ? queryAll("interests") : []]);
    const since = Date.now() - DESK_DAYS * DAY_MS;
    const out: Signal[] = [];
    const nameOf = (id: string) => byId.get(id)?.name ?? id.slice(OFF_SITE.length);
    const add = (id: string, key: string, title: string, dates: string[], attioUrl: string | null | undefined) => {
      const c = byId.get(id);
      const s = { type: "desk" as const, title, url: c ? `/companies/${id}` : (attioUrl ?? "https://app.attio.com"), sourceName: "Attio", source: "attio" as const, publishedAt: new Date(Math.max(...dates.map((d) => Date.parse(d)))).toISOString() };
      out.push(c ? signal(c, s, key) : { ...s, id: `x:${id}:${key}`, companyId: null, companyName: nameOf(id), stage: null, others: [] });
    };

    for (const [id, all] of blocks) {
      const fresh = all.filter((b) => Date.parse(b.date) >= since);
      const name = nameOf(id);
      // Stated prices only: no estimates, and none where the terms held more than one.
      const prices = (list: typeof all) => list.flatMap((b) => (b.pps !== null && b.ppsBasis === null && !b.priceNeedsCheck ? [b.pps] : []));
      const now = prices(fresh);
      const before = prices(all.filter((b) => Date.parse(b.date) < since && Date.parse(b.date) >= since - 60 * DAY_MS));
      const change = now.length > 0 && before.length >= 2 ? median(now) / median(before) - 1 : 0;
      // A jump past half or double is a typo or another share class, not a price move.
      const moved = Math.abs(change) >= 0.05 && change > -0.5 && change < 1;
      if (fresh.length < 2 && !moved) continue;
      const price = moved ? `, typical price ${change < 0 ? "down" : "up"} ${Math.round(Math.abs(change) * 100)}% to $${median(now).toFixed(2)} a share` : "";
      add(id, "blocks", `${plural(fresh.length, "new block")} of ${name} in the last ${DESK_DAYS} days${price}`, fresh.map((b) => b.date), fresh[0]?.attioUrl);
    }

    const assets = await namesFor("companies", new Set(interests.flatMap((i) => refs(i, "asset"))));
    const wanted = new Map<string, { dates: string[]; url?: string }>();
    for (const i of interests) {
      if (Date.parse(i.created_at) < since) continue;
      const asset = assets.get(refs(i, "asset")[0] ?? "");
      if (!asset) continue;
      const id = siteIdFor(asset) ?? `${OFF_SITE}${asset}`;
      wanted.set(id, { dates: [...(wanted.get(id)?.dates ?? []), i.created_at], url: i.web_url });
    }
    for (const [id, { dates, url }] of wanted) if (dates.length >= 2) add(id, "interests", `${dates.length} new investor interests in ${nameOf(id)} in the last ${DESK_DAYS} days`, dates, url);
    return out;
  });

// ---- Job pages: roles a company fills when it gets ready to list ----

const IPO_ROLE = /\b(IPO|investor relations|SOX|SEC reporting|external reporting|public company|stock (plan )?administ\w+|equity administ\w+|corporate secretary|chief financial officer|CFO)\b/i;
const JOB_DAYS = 90;
type Job = { title: string; url: string; posted: string };

async function openRoles([provider, slug]: string[]): Promise<Job[]> {
  const url =
    provider === "greenhouse" ? `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs` : provider === "ashby" ? `https://api.ashbyhq.com/posting-api/job-board/${slug}` : `https://api.lever.co/v0/postings/${slug}?mode=json`;
  const res = await fetch(url, { cache: "no-store", headers: UA, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`${provider} ${slug}: HTTP ${res.status}`);
  const data = await res.json();
  const jobs: Job[] =
    provider === "greenhouse"
      ? data.jobs.map((j: { title: string; absolute_url: string; first_published: string }) => ({ title: j.title, url: j.absolute_url, posted: j.first_published }))
      : provider === "ashby"
        ? data.jobs.map((j: { title: string; jobUrl: string; publishedAt: string }) => ({ title: j.title, url: j.jobUrl, posted: j.publishedAt }))
        : data.map((j: { text: string; hostedUrl: string; createdAt: number }) => ({ title: j.text, url: j.hostedUrl, posted: new Date(j.createdAt).toISOString() }));
  return jobs.filter((j) => IPO_ROLE.test(j.title) && j.posted && Date.parse(j.posted) > Date.now() - JOB_DAYS * DAY_MS);
}

// The boards are megabytes, so only the few roles that match are kept, for a day.
const loadJobs = unstable_cache(
  async () => {
    const todo = Object.entries(boards as Record<string, string[]>).filter(([id]) => byId.has(id) && !byId.get(id)!.publicListing);
    const total = todo.length;
    const found: Record<string, Job[]> = {};
    let failed = 0;
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        for (let next = todo.shift(); next; next = todo.shift()) {
          try {
            const roles = await openRoles(next[1]);
            if (roles.length > 0) found[next[0]] = roles;
          } catch {
            failed++;
          }
        }
      })
    );
    if (failed > total / 4) throw new Error(`${failed} of ${total} job pages failed`); // not kept, so it is tried again
    return found;
  },
  ["signal-jobs-2"],
  { revalidate: 24 * HOUR }
);

export const jobSignals = () =>
  orEmpty("job pages", async () =>
    Object.entries(await loadJobs()).map(([id, roles]) => {
      const c = byId.get(id)!;
      const newest = [...roles].sort((a, b) => Date.parse(b.posted) - Date.parse(a.posted))[0];
      const titles = [...new Set(roles.map((r) => r.title.trim()))];
      const more = titles.length - 1;
      const name = newest.title.trim();
      return signal(c, { type: "hiring", title: `${c.name} is hiring: ${name}${more > 0 ? `, and ${plural(more, "similar role")}` : ""}`, url: newest.url, sourceName: "Company job page", source: "jobs", publishedAt: new Date(newest.posted).toISOString() }, "jobs");
    })
  );

// ---- US government contracts (usaspending.gov) ----

const CONTRACT_DAYS = 120; // Defense contracts are published about 90 days late
const MIN_CONTRACT_USD = 1_000_000;
const CONTRACTORS = [
  "anduril-industries", "shield-ai", "saronic", "epirus", "hadrian", "blue-origin", "stoke-space", "varda-space-industries", "loft-orbital", "leolabs", "scale-ai", "sandboxaq", "psiquantum", "zipline-international",
  "gecko-robotics", "onebrief", "tanium", "netskope", "verkada", "redwood-materials", "tae-technologies", "xlight", "kobold-metals", "databricks", "openai", "anthropic", "dataminr", "dragos", "apptronik",
  "agility-robotics", "figure-ai", "fieldai", "energyx", "flexport", "divergent-3d", "datarobot", "vectra-ai", "chainalysis", "arctic-wolf", "cohesity", "radiant", "skild-ai",
];
type Award = { "Recipient Name": string; "Award Amount": number; Description: string | null; "Awarding Sub Agency": string; "Base Obligation Date": string; generated_internal_id: string };

const loadContracts = unstable_cache(
  async () => {
    const list = CONTRACTORS.flatMap((id) => byId.get(id) ?? []);
    const groups = Array.from({ length: Math.ceil(list.length / 11) }, (_, i) => list.slice(i * 11, (i + 1) * 11));
    const pages = await Promise.all(
      groups.map(async (group) => {
        const res = await fetch("https://api.usaspending.gov/api/v2/search/spending_by_award/", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify({
            filters: {
              recipient_search_text: group.map((c) => newsNameFor(c.id, c.name)),
              award_type_codes: ["A", "B", "C", "D"],
              time_period: [{ start_date: day(Date.now() - CONTRACT_DAYS * DAY_MS), end_date: day(Date.now()), date_type: "new_awards_only" }],
            },
            fields: ["Recipient Name", "Award Amount", "Description", "Awarding Sub Agency", "Base Obligation Date", "generated_internal_id"],
            sort: "Award Amount",
            order: "desc",
            limit: 100,
            page: 1,
          }),
        });
        if (!res.ok) throw new Error(`usaspending.gov responded ${res.status}`);
        return ((await res.json()) as { results: Award[] }).results;
      })
    );
    return pages.flat().filter((a) => a["Award Amount"] >= MIN_CONTRACT_USD);
  },
  ["signal-contracts-1"],
  { revalidate: 12 * HOUR }
);

export const contractSignals = () =>
  orEmpty("contracts", async () => {
    const perCompany = new Map<string, number>();
    return (await loadContracts()).flatMap((a) => {
      const c = CONTRACTORS.flatMap((id) => byId.get(id) ?? []).find((c) => isCompanyItself(a["Recipient Name"], newsNameFor(c.id, c.name)));
      if (!c || (perCompany.get(c.id) ?? 0) >= 3) return []; // the three biggest
      perCompany.set(c.id, (perCompany.get(c.id) ?? 0) + 1);
      const what = (a.Description ?? "").toLowerCase().replace(/\s+/g, " ").trim();
      const title = `${c.name} won a ${formatCompactUsd(a["Award Amount"])} contract from ${a["Awarding Sub Agency"]}${what ? `: ${what.length > 90 ? `${what.slice(0, 90).trimEnd()}…` : what}` : ""}`;
      return [signal(c, { type: "deal", title, url: `https://www.usaspending.gov/award/${a.generated_internal_id}`, sourceName: "USAspending.gov", source: "gov", publishedAt: `${a["Base Obligation Date"]}T12:00:00.000Z` }, a.generated_internal_id)];
    });
  });

// ---- Bankruptcy courts (courtlistener.com's public feed of court records) ----

const COURT_DAYS = 90;

/** Lawsuits filed by or against directory companies in US federal courts. */
export const lawsuitSignals = () =>
  orEmpty("lawsuits", async () => {
    const list = companies.filter((c) => !AMBIGUOUS[c.id]);
    const groups = Array.from({ length: Math.ceil(list.length / 12) }, (_, i) => list.slice(i * 12, (i + 1) * 12));
    const from = new Date(Math.floor((Date.now() - 45 * DAY_MS) / (7 * DAY_MS)) * 7 * DAY_MS);
    const { results } = await runAll(
      groups.map((group) => async () => {
        const url = new URL("https://www.courtlistener.com/feed/search/");
        url.search = new URLSearchParams({ type: "r", q: `caseName:(${group.map((c) => `"${newsNameFor(c.id, c.name)}"`).join(" OR ")}) AND dateFiled:[${day(from.getTime())} TO *]`, order_by: "dateFiled desc" }).toString();
        const res = await fetch(url, { next: { revalidate: 24 * HOUR }, headers: UA, signal: AbortSignal.timeout(12000) });
        if (!res.ok) throw new Error(`courtlistener.com responded ${res.status}`);
        const cases = new Map<string, Signal>();
        for (const item of (await parser.parseString(await res.text())).items) {
          const docket = item.link?.match(/\/docket\/(\d+)\//)?.[1];
          const parties = (item.title ?? "").split(" v. ");
          if (!docket || !item.link || !item.isoDate || parties.length < 2) continue;
          const c = group.find((c) => parties.some((p) => isCompanyItself(p.replace(/,? et al\.?$/i, "").trim(), newsNameFor(c.id, c.name))));
          if (c && !cases.has(docket)) cases.set(docket, signal(c, { type: "trouble", title: `Court case: ${item.title!.trim()}`, url: item.link, sourceName: (item as { author?: string }).author ?? "US court", source: "court", publishedAt: item.isoDate }, `case:${docket}`));
        }
        return [...cases.values()];
      }),
      "lawsuits"
    );
    return results;
  });

export const courtSignals = () =>
  orEmpty("courts", async () => {
    const groups = Array.from({ length: Math.ceil(companies.length / 40) }, (_, i) => companies.slice(i * 40, (i + 1) * 40));
    const out = new Map<string, Signal>();
    for (const group of groups) {
      const url = new URL("https://www.courtlistener.com/feed/search/");
      const names = group.map((c) => `"${newsNameFor(c.id, c.name)}"`).join(" OR ");
      const from = new Date(Math.floor((Date.now() - COURT_DAYS * DAY_MS) / (7 * DAY_MS)) * 7 * DAY_MS); // changes weekly, so the saved answer is reused
      url.search = new URLSearchParams({ type: "r", q: `caseName:(${names}) AND chapter:(7 OR 11) AND dateFiled:[${day(from.getTime())} TO *]`, order_by: "dateFiled desc" }).toString();
      const res = await fetch(url, { next: { revalidate: 12 * HOUR }, headers: UA, signal: AbortSignal.timeout(12000) }).catch(() => null);
      if (!res?.ok) {
        console.warn(`[signals] courts: one group failed (${res?.status ?? "no answer"})`); // the others still count
        continue;
      }
      for (const item of (await parser.parseString(await res.text())).items) {
        const debtor = (item.title ?? "").split(/ and | v\. /)[0].trim();
        const c = group.find((c) => isCompanyItself(debtor, newsNameFor(c.id, c.name)));
        // A bare common word ("Mercury") needs a company form behind it to be more than a coincidence.
        if (!c || out.has(c.id) || !item.link || !item.isoDate || (AMBIGUOUS[c.id] && debtor.length === newsNameFor(c.id, c.name).length)) continue;
        out.set(c.id, signal(c, { type: "bankruptcy", title: `Bankruptcy court filing: ${debtor}`, url: item.link, sourceName: "US bankruptcy court", source: "court", publishedAt: item.isoDate }, "court"));
      }
    }
    return [...out.values()];
  });

// ---- Merger authorities and the US Justice Department: headlines, sorted by the news rules ----

const OFFICIAL_FEEDS = [
  { name: "UK merger authority (CMA)", url: "https://www.gov.uk/cma-cases.atom?case_type%5B%5D=mergers" },
  { name: "European Commission", url: "https://ec.europa.eu/commission/presscorner/api/rss?language=en&pagesize=50" },
  { name: "US Justice Department", url: "https://www.justice.gov/news/rss?type=press_release&m=1" },
];

export async function regulatorArticles(): Promise<Article[]> {
  const lists = await Promise.all(
    OFFICIAL_FEEDS.map(({ name, url }) =>
      orEmpty(name, async () => {
        const res = await fetch(url, { next: { revalidate: 2 * HOUR }, headers: UA, signal: AbortSignal.timeout(10000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { items } = await parser.parseString(await res.text());
        return items.flatMap((i) => (i.title && i.link && i.isoDate ? [toArticle({ title: i.title, url: i.link, sourceName: name, publishedAt: i.isoDate })] : []));
      })
    )
  );
  return lists.flat();
}
