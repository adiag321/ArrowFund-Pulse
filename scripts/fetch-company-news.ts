// Local/manual runner: fetches real news for specific companies (by id, from data/companies.json)
// and merges the result into data/company-news.json, keyed by company id.
// Usage: tsx scripts/fetch-company-news.ts openai [other-id ...]

import { config } from "dotenv";
import fs from "fs";
import path from "path";
import { fetchCompanyNews } from "../src/lib/companyNewsFetcher";
import { fetchAllRssItems, type FetchFailure } from "../src/lib/newsFetcher";
import {
  scanAndApplyValuationSignals,
  dedupeNearMisses,
  VALUATION_LOG_MAX_ENTRIES,
  type ValuationAuditEntry,
  type ValuationNearMiss,
} from "../src/lib/valuationSignals";
import { scanAndApplyRevenueSignals, type RevenueAuditEntry } from "../src/lib/revenueSignals";
import type { Article } from "../src/types/article";
import type { Company } from "../src/types/company";
import type { CompanyDetail } from "../src/types/companyDetail";

config({ path: ".env.local" });

const COMPANIES_PATH = path.join(__dirname, "..", "data", "companies.json");
const NEWS_PATH = path.join(__dirname, "..", "data", "company-news.json");
const DETAILS_PATH = path.join(__dirname, "..", "data", "company-details.json");
const AUDIT_LOG_PATH = path.join(__dirname, "..", "data", "valuation-updates-log.json");
const NEAR_MISS_LOG_PATH = path.join(__dirname, "..", "data", "valuation-near-misses-log.json");
const REVENUE_LOG_PATH = path.join(__dirname, "..", "data", "revenue-updates-log.json");

function loadCompanies(): Company[] {
  return JSON.parse(fs.readFileSync(COMPANIES_PATH, "utf-8"));
}

function loadJson<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return fallback;
  }
}

async function main() {
  const ids = process.argv.slice(2);
  if (ids.length === 0) {
    console.error("Usage: tsx scripts/fetch-company-news.ts <company-id> [company-id ...]");
    process.exit(1);
  }

  const companies = loadCompanies();
  const existing = loadJson<Record<string, Article[]>>(NEWS_PATH, {});

  console.log("[fetch-company-news] Fetching RSS feeds (shared across all companies)...");
  const rssFailures: FetchFailure[] = [];
  const rssItems = await fetchAllRssItems(rssFailures);
  if (rssFailures.length) console.warn(`[fetch-company-news] ${rssFailures.length} RSS feed failure(s):`, rssFailures);

  for (const id of ids) {
    const company = companies.find((c) => c.id === id);
    if (!company) {
      console.warn(`[fetch-company-news] Unknown company id: ${id} — skipped`);
      continue;
    }
    console.log(`[fetch-company-news] Fetching news for ${company.name}...`);
    const articles = await fetchCompanyNews(
      company.name,
      { gnews: process.env.GNEWS_API_KEY, nyt: process.env.NYT_API_KEY },
      rssItems
    );
    existing[id] = articles;
    console.log(`[fetch-company-news] ${company.name}: ${articles.length} article(s)`);
  }

  fs.writeFileSync(NEWS_PATH, JSON.stringify(existing, null, 2));
  console.log(`[fetch-company-news] Wrote ${NEWS_PATH}`);

  // Same valuation-signal extraction the production cron runs — re-scans the articles just
  // written above (no new API calls) and auto-updates company-details.json when a clear,
  // sanity-checked signal is found. Local-only mirror of the Blob-backed production path.
  const companyDetails = loadJson<Record<string, CompanyDetail>>(DETAILS_PATH, {});
  const { changed: valuationChanged, auditEntries, nearMisses } = scanAndApplyValuationSignals(
    companies,
    companyDetails,
    existing
  );
  const { changed: revenueChanged, auditEntries: revenueEntries } = scanAndApplyRevenueSignals(
    companies,
    companyDetails,
    existing
  );

  if (valuationChanged || revenueChanged) {
    fs.writeFileSync(DETAILS_PATH, JSON.stringify(companyDetails, null, 2));
    console.log(`[fetch-company-news] Applied ${auditEntries.length} valuation + ${revenueEntries.length} revenue signal(s) — wrote ${DETAILS_PATH}`);
  }
  if (auditEntries.length) {
    const auditLog = loadJson<ValuationAuditEntry[]>(AUDIT_LOG_PATH, []);
    fs.writeFileSync(AUDIT_LOG_PATH, JSON.stringify([...auditLog, ...auditEntries].slice(-VALUATION_LOG_MAX_ENTRIES), null, 2));
  }
  if (revenueEntries.length) {
    const revenueLog = loadJson<RevenueAuditEntry[]>(REVENUE_LOG_PATH, []);
    fs.writeFileSync(REVENUE_LOG_PATH, JSON.stringify([...revenueLog, ...revenueEntries].slice(-VALUATION_LOG_MAX_ENTRIES), null, 2));
  }
  if (nearMisses.length) {
    const nearMissLog = loadJson<ValuationNearMiss[]>(NEAR_MISS_LOG_PATH, []);
    const deduped = dedupeNearMisses(nearMissLog, nearMisses).slice(-VALUATION_LOG_MAX_ENTRIES);
    fs.writeFileSync(NEAR_MISS_LOG_PATH, JSON.stringify(deduped, null, 2));
    console.log(`[fetch-company-news] Logged ${nearMisses.length} near-miss signal(s) for review — wrote ${NEAR_MISS_LOG_PATH}`);
  }
}

main().catch((err) => {
  console.error("[fetch-company-news] Fatal error:", err);
  process.exit(1);
});
