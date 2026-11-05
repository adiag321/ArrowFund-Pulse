import crypto from "crypto";
import Parser from "rss-parser";
import type { Article } from "@/types/article";
import sourcesConfig from "../../sources.config.json";

const MAX_AGE_DAYS = 31;
const keywordRegex = new RegExp(sourcesConfig.keywordFilters.join("|"), "i");
const rssParser = new Parser();

export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const firmRegexes = sourcesConfig.firms.map((firm) => ({
  name: firm,
  regex: new RegExp(`\\b${escapeRegex(firm)}\\b`, "i"),
}));
const sectorEntries = Object.entries(sourcesConfig.sectors).map(([sector, keywords]) => ({
  sector,
  regex: new RegExp((keywords as string[]).join("|"), "i"),
}));
const categoryEntries = Object.entries(sourcesConfig.categoryKeywords).map(([category, keywords]) => ({
  category: category as Article["category"],
  regex: new RegExp((keywords as string[]).join("|"), "i"),
}));
// Pre-Seed checked before Seed so "pre-seed" isn't also tagged as "Seed".
const peTagEntries = Object.entries(sourcesConfig.peTags).map(([label, pattern]) => ({
  label,
  regex: new RegExp(pattern, "i"),
}));
const vcTagEntries = Object.entries(sourcesConfig.vcTags).map(([label, pattern]) => ({
  label,
  regex: new RegExp(pattern, "i"),
}));

export type FetchFailure = { source: string; message: string; timestamp: string };

function hashId(url: string): string {
  return crypto.createHash("sha256").update(url.trim().toLowerCase()).digest("hex").slice(0, 16);
}

function normalizeForDedup(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ").replace(/[?#].*$/, "");
}

function tagArticle(text: string, category: Article["category"]): string[] | undefined {
  const entries = category === "Venture Capital" ? vcTagEntries : peTagEntries;
  const found = entries.filter(({ regex }) => regex.test(text)).map(({ label }) => label);
  return found.length ? found : undefined;
}

function matchFirms(text: string): string[] | undefined {
  const found = firmRegexes.filter(({ regex }) => regex.test(text)).map(({ name }) => name);
  return found.length ? found : undefined;
}

function inferSector(text: string): string | undefined {
  return sectorEntries.find(({ regex }) => regex.test(text))?.sector;
}

function classifyCategory(text: string): Article["category"] {
  // Venture Capital keywords are more specific, so check them first;
  // default to Private Equity since that's the broader/original scope.
  const vc = categoryEntries.find((c) => c.category === "Venture Capital");
  if (vc?.regex.test(text)) return "Venture Capital";
  return "Private Equity";
}

export function toArticle(input: {
  title: string;
  url: string;
  summary?: string | null;
  sourceName?: string | null;
  publishedAt?: string | null;
  category?: Article["category"];
}): Article {
  const safeSummary = input.summary?.trim() ? input.summary.trim().slice(0, 400) : "No summary available.";
  const haystack = `${input.title} ${safeSummary}`;
  const category = input.category ?? classifyCategory(haystack);
  return {
    id: hashId(input.url),
    title: input.title.trim(),
    url: input.url.trim(),
    summary: safeSummary,
    sourceName: input.sourceName || "Unknown source",
    publishedAt: input.publishedAt ? new Date(input.publishedAt).toISOString() : new Date().toISOString(),
    fetchedAt: new Date().toISOString(),
    tags: tagArticle(haystack, category),
    firms: matchFirms(haystack),
    sector: inferSector(haystack),
    category,
  };
}

type GNewsArticle = {
  title: string;
  url: string;
  description?: string;
  publishedAt?: string;
  source?: { name?: string };
};

async function fetchGNewsQuery(
  queryConfig: { category: string; query: string; lang: string; max: number },
  apiKey: string,
  failures: FetchFailure[]
): Promise<Article[]> {
  const url = new URL("https://gnews.io/api/v4/search");
  url.searchParams.set("q", queryConfig.query);
  url.searchParams.set("lang", queryConfig.lang || "en");
  url.searchParams.set("max", String(queryConfig.max || 25));
  url.searchParams.set("apikey", apiKey);

  try {
    const res = await fetch(url.toString());
    if (!res.ok) {
      throw new Error(`GNews API responded ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    return ((data.articles as GNewsArticle[]) || []).map((a) =>
      toArticle({
        title: a.title,
        url: a.url,
        summary: a.description,
        sourceName: a.source?.name,
        publishedAt: a.publishedAt,
        category: queryConfig.category as Article["category"],
      })
    );
  } catch (err) {
    failures.push({
      source: `gnews:${queryConfig.category}`,
      message: (err as Error).message,
      timestamp: new Date().toISOString(),
    });
    return [];
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchFromGNews(apiKey: string | undefined, failures: FetchFailure[]): Promise<Article[]> {
  if (!apiKey) {
    failures.push({ source: "gnews", message: "GNEWS_API_KEY not set — skipped", timestamp: new Date().toISOString() });
    return [];
  }

  // Run sequentially with a short gap — GNews's free tier rate-limits rapid concurrent requests.
  const results: Article[] = [];
  for (const [index, queryConfig] of sourcesConfig.gnews.entries()) {
    if (index > 0) await sleep(1200);
    results.push(...(await fetchGNewsQuery(queryConfig, apiKey, failures)));
  }
  return results;
}

type NYTDoc = {
  headline?: { main?: string };
  web_url: string;
  abstract?: string;
  snippet?: string;
  pub_date?: string;
  source?: string;
};

async function fetchNYTQuery(
  queryConfig: { category: string; query: string },
  apiKey: string,
  failures: FetchFailure[]
): Promise<Article[]> {
  const url = new URL("https://api.nytimes.com/svc/search/v2/articlesearch.json");
  url.searchParams.set("q", queryConfig.query);
  url.searchParams.set("sort", "newest");
  url.searchParams.set("api-key", apiKey);

  try {
    const res = await fetch(url.toString());
    if (!res.ok) {
      throw new Error(`NYT API responded ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    const docs = (data.response?.docs as NYTDoc[]) || [];
    return docs.map((d) =>
      toArticle({
        title: d.headline?.main || "",
        url: d.web_url,
        summary: d.abstract || d.snippet,
        sourceName: d.source || "The New York Times",
        publishedAt: d.pub_date,
        category: queryConfig.category as Article["category"],
      })
    );
  } catch (err) {
    failures.push({
      source: `nyt:${queryConfig.category}`,
      message: (err as Error).message,
      timestamp: new Date().toISOString(),
    });
    return [];
  }
}

async function fetchFromNYT(apiKey: string | undefined, failures: FetchFailure[]): Promise<Article[]> {
  if (!apiKey) {
    failures.push({ source: "nyt", message: "NYT_API_KEY not set — skipped", timestamp: new Date().toISOString() });
    return [];
  }

  // NYT's free tier allows 5 requests/minute — space queries well under that.
  const results: Article[] = [];
  for (const [index, queryConfig] of sourcesConfig.nyt.entries()) {
    if (index > 0) await sleep(13000);
    results.push(...(await fetchNYTQuery(queryConfig, apiKey, failures)));
  }
  return results;
}

async function fetchFromRss(failures: FetchFailure[], options?: { applyKeywordFilter?: boolean }): Promise<Article[]> {
  const applyKeywordFilter = options?.applyKeywordFilter ?? true;
  const results: Article[] = [];
  for (const feed of sourcesConfig.rssFeeds) {
    try {
      const parsed = await rssParser.parseURL(feed.url);
      for (const item of parsed.items || []) {
        const haystack = `${item.title || ""} ${item.contentSnippet || item.content || ""}`;
        if (applyKeywordFilter && !feed.skipKeywordFilter && !keywordRegex.test(haystack)) continue;
        if (!item.link || !item.title) continue;
        results.push(
          toArticle({
            title: item.title,
            url: item.link,
            summary: item.contentSnippet || item.content,
            sourceName: feed.name,
            publishedAt: item.isoDate || item.pubDate,
          })
        );
      }
    } catch (err) {
      failures.push({ source: `rss:${feed.name}`, message: (err as Error).message, timestamp: new Date().toISOString() });
    }
  }
  return results;
}

// Unfiltered variant for company-name matching — returns every item from every feed
// regardless of PE/VC topic relevance, so callers can filter by company name instead.
export async function fetchAllRssItems(failures: FetchFailure[]): Promise<Article[]> {
  return fetchFromRss(failures, { applyKeywordFilter: false });
}

function dedupe(existing: Article[], incoming: Article[]): Article[] {
  const seenUrls = new Set(existing.map((a) => normalizeForDedup(a.url)));
  const seenTitles = new Set(existing.map((a) => normalizeForDedup(a.title)));
  const merged = [...existing];

  for (const article of incoming) {
    const urlKey = normalizeForDedup(article.url);
    const titleKey = normalizeForDedup(article.title);
    if (seenUrls.has(urlKey) || seenTitles.has(titleKey)) continue;
    seenUrls.add(urlKey);
    seenTitles.add(titleKey);
    merged.push(article);
  }

  return merged;
}

function pruneOld(articles: Article[]): Article[] {
  const cutoff = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  return articles.filter((a) => new Date(a.publishedAt).getTime() >= cutoff);
}

export async function runFetch(
  existing: Article[],
  apiKeys: { gnews: string | undefined; nyt: string | undefined }
) {
  const failures: FetchFailure[] = [];
  const [gnewsArticles, nytArticles, rssArticles] = await Promise.all([
    fetchFromGNews(apiKeys.gnews, failures),
    fetchFromNYT(apiKeys.nyt, failures),
    fetchFromRss(failures),
  ]);
  const incoming = [...gnewsArticles, ...nytArticles, ...rssArticles];

  const merged = dedupe(existing, incoming);
  const newCount = merged.length - existing.length;
  const pruned = pruneOld(merged);
  const prunedCount = merged.length - pruned.length;
  pruned.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  return {
    articles: pruned,
    stats: {
      gnewsCount: gnewsArticles.length,
      nytCount: nytArticles.length,
      rssCount: rssArticles.length,
      newCount,
      prunedCount,
      total: pruned.length,
    },
    failures,
  };
}
