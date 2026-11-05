import { NextRequest, NextResponse } from "next/server";
import { head, put } from "@vercel/blob";
import { fetchGNewsForCompany, fetchNYTForCompany, matchRssForCompany, mergeAndCapArticles } from "@/lib/companyNewsFetcher";
import { fetchAllRssItems } from "@/lib/newsFetcher";
import { companies, getAllCompanies, COMPANIES_BLOB_PATHNAME } from "@/lib/companies";
import { getAllCompanyDetails, COMPANY_DETAILS_BLOB_PATHNAME } from "@/lib/companyDetails";
import { formatCompactUsd } from "@/lib/pricing";
import {
  scanAndApplyValuationSignals,
  dedupeNearMisses,
  VALUATION_LOG_BLOB_PATHNAME,
  VALUATION_NEAR_MISS_BLOB_PATHNAME,
  VALUATION_LOG_MAX_ENTRIES,
  type ValuationAuditEntry,
  type ValuationNearMiss,
} from "@/lib/valuationSignals";
import { scanAndApplyRevenueSignals, REVENUE_LOG_BLOB_PATHNAME, type RevenueAuditEntry } from "@/lib/revenueSignals";
import type { Article } from "@/types/article";
import type { Company } from "@/types/company";
import type { FetchFailure } from "@/lib/newsFetcher";

const NEWS_BLOB_PATHNAME = "company-news.json";
const MAIN_CURSOR_BLOB_PATHNAME = "company-news-cursor.json";
const NYT_CURSOR_BLOB_PATHNAME = "company-news-nyt-cursor.json";

// Three independent tracks:
//
// - "RSS track": free, no quota, no meaningful per-request wait (it's one shared pre-fetched
//   pool matched client-side) — so it runs against ALL 100 companies on every single
//   invocation. There's no reason to ration something that costs nothing.
// - "GNews track": GNews's free tier caps out at 100 requests/day, so this rotates a batch
//   on its own cursor — a full rotation through all 100 companies completes in ~4 daily runs.
// - "NYT track": NYT's free tier forces a ~13s gap between requests, so only a handful of
//   companies fit in one run without blowing Vercel's 60s timeout. Running it as a SEPARATE
//   cursor means it doesn't slow down the other two tracks — it just contributes NYT
//   coverage opportunistically, on its own (much slower, ~34-run) rotation.
//
// Each company's stored article list is MERGED with fresh results, not overwritten — so a
// RSS-only run never erases GNews/NYT articles a previous run already added, and vice versa.
const MAIN_BATCH_SIZE = 30;
const NYT_BATCH_SIZE = 3;
const GNEWS_REQUEST_GAP_MS = 1200;
const NYT_REQUEST_GAP_MS = 13000;

export const maxDuration = 60;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function loadBlobJson<T>(pathname: string, fallback: T): Promise<T> {
  try {
    const meta = await head(pathname);
    const res = await fetch(meta.url, { cache: "no-store" });
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

function putBlobJson(pathname: string, data: unknown) {
  return put(pathname, JSON.stringify(data, null, 2), {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

function pickBatch(startIndex: number, size: number): Company[] {
  const batchSize = Math.min(size, companies.length);
  return Array.from({ length: batchSize }, (_, i) => companies[(startIndex + i) % companies.length]);
}

function runRssTrack(rssItems: Article[]): { id: string; articles: Article[] }[] {
  return companies.map((company) => ({ id: company.id, articles: matchRssForCompany(rssItems, company.name) }));
}

async function runGnewsTrack(batch: Company[], gnewsKey: string | undefined): Promise<{ id: string; articles: Article[] }[]> {
  if (!gnewsKey) return [];
  const out: { id: string; articles: Article[] }[] = [];
  for (const [index, company] of batch.entries()) {
    if (index > 0) await sleep(GNEWS_REQUEST_GAP_MS);
    try {
      out.push({ id: company.id, articles: await fetchGNewsForCompany(company.name, gnewsKey) });
    } catch (err) {
      console.warn(`[cron/fetch-company-news] gnews-track failed for ${company.id}:`, (err as Error).message);
    }
  }
  return out;
}

async function runNytTrack(batch: Company[], nytKey: string | undefined): Promise<{ id: string; articles: Article[] }[]> {
  if (!nytKey) return [];
  const out: { id: string; articles: Article[] }[] = [];
  for (const [index, company] of batch.entries()) {
    if (index > 0) await sleep(NYT_REQUEST_GAP_MS);
    try {
      out.push({ id: company.id, articles: await fetchNYTForCompany(company.name, nytKey) });
    } catch (err) {
      console.warn(`[cron/fetch-company-news] nyt-track failed for ${company.id}:`, (err as Error).message);
    }
  }
  return out;
}

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const gnewsKey = process.env.GNEWS_API_KEY;
  const nytKey = process.env.NYT_API_KEY;
  if (companies.length === 0) {
    return NextResponse.json({ ok: true, processed: [] });
  }

  const rssFailures: FetchFailure[] = [];
  const rssItems = await fetchAllRssItems(rssFailures);

  const existingNews = await loadBlobJson<Record<string, Article[]>>(NEWS_BLOB_PATHNAME, {});
  const mainCursor = await loadBlobJson<{ nextIndex: number }>(MAIN_CURSOR_BLOB_PATHNAME, { nextIndex: 0 });
  const nytCursor = await loadBlobJson<{ nextIndex: number }>(NYT_CURSOR_BLOB_PATHNAME, { nextIndex: 0 });

  const mainStart = mainCursor.nextIndex % companies.length;
  const nytStart = nytCursor.nextIndex % companies.length;
  const mainBatch = pickBatch(mainStart, MAIN_BATCH_SIZE);
  const nytBatch = pickBatch(nytStart, NYT_BATCH_SIZE);

  const rssResults = runRssTrack(rssItems);
  const [gnewsResults, nytResults] = await Promise.all([
    runGnewsTrack(mainBatch, gnewsKey),
    runNytTrack(nytBatch, nytKey),
  ]);

  for (const { id, articles } of [...rssResults, ...gnewsResults, ...nytResults]) {
    existingNews[id] = mergeAndCapArticles(existingNews[id] ?? [], articles);
  }

  const nextMainIndex = (mainStart + mainBatch.length) % companies.length;
  const nextNytIndex = (nytStart + nytBatch.length) % companies.length;

  await putBlobJson(NEWS_BLOB_PATHNAME, existingNews);
  await putBlobJson(MAIN_CURSOR_BLOB_PATHNAME, { nextIndex: nextMainIndex, updatedAt: new Date().toISOString() });
  await putBlobJson(NYT_CURSOR_BLOB_PATHNAME, { nextIndex: nextNytIndex, updatedAt: new Date().toISOString() });

  const companyDetails = await getAllCompanyDetails();
  const { changed: valuationChanged, auditEntries, nearMisses } = scanAndApplyValuationSignals(
    companies,
    companyDetails,
    existingNews
  );
  const { changed: revenueChanged, auditEntries: revenueEntries } = scanAndApplyRevenueSignals(
    companies,
    companyDetails,
    existingNews
  );

  if (valuationChanged || revenueChanged) {
    await putBlobJson(COMPANY_DETAILS_BLOB_PATHNAME, companyDetails);
  }

  // Keeps the Market Signal grid card's valuation from drifting away from the detail page's
  // auto-updated consensusValuationUsd — only the numeric/display fields sync; id, name,
  // sector, region, and description stay whatever the static roster says.
  if (valuationChanged) {
    const liveCompanies = await getAllCompanies();
    let companiesChanged = false;
    const updatedCompanies = liveCompanies.map((c) => {
      const detail = companyDetails[c.id];
      if (!detail || detail.consensusValuationUsd === c.valuationUsd) return c;
      companiesChanged = true;
      return { ...c, valuationUsd: detail.consensusValuationUsd, valuation: formatCompactUsd(detail.consensusValuationUsd) };
    });
    if (companiesChanged) {
      await putBlobJson(COMPANIES_BLOB_PATHNAME, updatedCompanies);
    }
  }
  if (auditEntries.length) {
    const auditLog = await loadBlobJson<ValuationAuditEntry[]>(VALUATION_LOG_BLOB_PATHNAME, []);
    await putBlobJson(VALUATION_LOG_BLOB_PATHNAME, [...auditLog, ...auditEntries].slice(-VALUATION_LOG_MAX_ENTRIES));
  }
  if (revenueEntries.length) {
    const revenueLog = await loadBlobJson<RevenueAuditEntry[]>(REVENUE_LOG_BLOB_PATHNAME, []);
    await putBlobJson(REVENUE_LOG_BLOB_PATHNAME, [...revenueLog, ...revenueEntries].slice(-VALUATION_LOG_MAX_ENTRIES));
  }
  if (nearMisses.length) {
    const nearMissLog = await loadBlobJson<ValuationNearMiss[]>(VALUATION_NEAR_MISS_BLOB_PATHNAME, []);
    const deduped = dedupeNearMisses(nearMissLog, nearMisses).slice(-VALUATION_LOG_MAX_ENTRIES);
    await putBlobJson(VALUATION_NEAR_MISS_BLOB_PATHNAME, deduped);
  }

  if (rssFailures.length) {
    console.warn("[cron/fetch-company-news] RSS failures:", rssFailures);
  }

  return NextResponse.json({
    ok: true,
    rssTrack: { processed: rssResults.length },
    gnewsTrack: { processed: gnewsResults.length, nextIndex: nextMainIndex },
    nytTrack: { processed: nytResults.length, nextIndex: nextNytIndex },
    rssFailures: rssFailures.length,
    valuationSignals: { applied: auditEntries.length, nearMisses: nearMisses.length },
    revenueSignals: { applied: revenueEntries.length },
  });
}
