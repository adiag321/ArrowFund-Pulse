import type { Article } from "@/types/article";
import { toArticle, escapeRegex } from "./newsFetcher";

const LOOKBACK_DAYS = 365;
const MAX_ARTICLES = 10;

function normalizeForDedup(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ").replace(/[?#].*$/, "");
}

// A company-name match in the body/summary only means the company got a passing mention —
// e.g. an AMD/Intel earnings piece that name-drops OpenAI as a customer, or an unrelated
// story a keyword search picked up on a tangential reference. Requiring the match in the
// HEADLINE is what actually means the article is ABOUT this company, not just near it.
function titleMentionsCompany(title: string, companyName: string): boolean {
  const regex = new RegExp(`\\b${escapeRegex(companyName)}\\b`, "i");
  return regex.test(title);
}

// `rssItems` is a shared, pre-fetched pool (see fetchAllRssItems) — RSS feeds aren't
// queryable by company name like GNews/NYT, so matching happens client-side here instead.
export function matchRssForCompany(rssItems: Article[], companyName: string): Article[] {
  return rssItems.filter((item) => titleMentionsCompany(item.title, companyName));
}

type GNewsArticle = {
  title: string;
  url: string;
  description?: string;
  publishedAt?: string;
  source?: { name?: string };
};

export async function fetchGNewsForCompany(companyName: string, apiKey: string): Promise<Article[]> {
  const from = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const url = new URL("https://gnews.io/api/v4/search");
  url.searchParams.set("q", `"${companyName}"`);
  url.searchParams.set("lang", "en");
  url.searchParams.set("from", from);
  url.searchParams.set("max", "25");
  url.searchParams.set("apikey", apiKey);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`GNews API responded ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return ((data.articles as GNewsArticle[]) || [])
    .filter((a) => titleMentionsCompany(a.title, companyName))
    .map((a) =>
      toArticle({ title: a.title, url: a.url, summary: a.description, sourceName: a.source?.name, publishedAt: a.publishedAt })
    );
}

type NYTDoc = {
  headline?: { main?: string };
  web_url: string;
  abstract?: string;
  snippet?: string;
  pub_date?: string;
  source?: string;
};

export async function fetchNYTForCompany(companyName: string, apiKey: string): Promise<Article[]> {
  const beginDate = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, "");
  const url = new URL("https://api.nytimes.com/svc/search/v2/articlesearch.json");
  url.searchParams.set("q", `"${companyName}"`);
  url.searchParams.set("sort", "newest");
  url.searchParams.set("begin_date", beginDate);
  url.searchParams.set("api-key", apiKey);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`NYT API responded ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const docs = (data.response?.docs as NYTDoc[]) || [];
  return docs
    .filter((d) => titleMentionsCompany(d.headline?.main || "", companyName))
    .map((d) =>
      toArticle({
        title: d.headline?.main || "",
        url: d.web_url,
        summary: d.abstract || d.snippet,
        sourceName: d.source || "The New York Times",
        publishedAt: d.pub_date,
      })
    );
}

// GNews (per-company query) + RSS (pre-fetched pool, matched by name) — both cheap/fast,
// no meaningful per-request wait, so these are grouped as the "fast track".
export async function fetchGNewsAndRssForCompany(
  companyName: string,
  gnewsKey: string | undefined,
  rssItems: Article[]
): Promise<Article[]> {
  const gnewsArticles = gnewsKey ? await fetchGNewsForCompany(companyName, gnewsKey) : [];
  const rssArticles = matchRssForCompany(rssItems, companyName);
  return [...gnewsArticles, ...rssArticles];
}

// Combines any number of article lists — e.g. freshly fetched results plus whatever was
// already stored for a company — deduping, dropping anything past the lookback window, and
// capping to the newest MAX_ARTICLES. Re-merging previously stored articles each time means
// a "fast track only" run never erases articles a slower source (NYT) contributed earlier.
export function mergeAndCapArticles(...lists: Article[][]): Article[] {
  return mergeNewest(MAX_ARTICLES, ...lists);
}

export function mergeNewest(max: number, ...lists: Article[][]): Article[] {
  const cutoff = Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const merged: Article[] = [];

  for (const article of lists.flat()) {
    if (new Date(article.publishedAt).getTime() < cutoff) continue;
    const urlKey = normalizeForDedup(article.url);
    const titleKey = normalizeForDedup(article.title);
    if (seenUrls.has(urlKey) || seenTitles.has(titleKey)) continue;
    seenUrls.add(urlKey);
    seenTitles.add(titleKey);
    merged.push(article);
  }

  merged.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  return merged.slice(0, max);
}

// Convenience wrapper for one-off/manual fetches (all sources, single company) — used by
// scripts/fetch-company-news.ts, where there's no batching/duration budget to manage.
export async function fetchCompanyNews(
  companyName: string,
  apiKeys: { gnews: string | undefined; nyt: string | undefined },
  rssItems: Article[] = []
): Promise<Article[]> {
  const [fastTrack, nytArticles] = await Promise.all([
    fetchGNewsAndRssForCompany(companyName, apiKeys.gnews, rssItems),
    apiKeys.nyt ? fetchNYTForCompany(companyName, apiKeys.nyt) : Promise.resolve([]),
  ]);
  return mergeAndCapArticles(fastTrack, nytArticles);
}
