import fs from "fs";
import path from "path";
import { head } from "@vercel/blob";
import {
  VALUATION_LOG_BLOB_PATHNAME,
  VALUATION_NEAR_MISS_BLOB_PATHNAME,
  type ValuationAuditEntry,
  type ValuationNearMiss,
} from "./valuationSignals";
import { REVENUE_LOG_BLOB_PATHNAME, type RevenueAuditEntry } from "./revenueSignals";

const LOCAL_AUDIT_LOG_PATH = path.join(process.cwd(), "data", "valuation-updates-log.json");
const LOCAL_NEAR_MISS_PATH = path.join(process.cwd(), "data", "valuation-near-misses-log.json");
const LOCAL_REVENUE_LOG_PATH = path.join(process.cwd(), "data", "revenue-updates-log.json");

function readLocalJson<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return fallback;
  }
}

async function readFromBlob<T>(pathname: string): Promise<T | null> {
  try {
    const meta = await head(pathname);
    const res = await fetch(meta.url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

// Same Blob-first, local-fallback pattern as companyNews.ts/companyDetails.ts. These logs are
// written by valuationSignals.ts (via the cron route in production, or scripts/fetch-company-news.ts
// locally) — this module only reads them, for display on the company detail page.
export async function getValuationAuditLog(companyId: string): Promise<ValuationAuditEntry[]> {
  let all: ValuationAuditEntry[] | null = null;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    all = await readFromBlob<ValuationAuditEntry[]>(VALUATION_LOG_BLOB_PATHNAME);
  }
  if (!all) all = readLocalJson<ValuationAuditEntry[]>(LOCAL_AUDIT_LOG_PATH, []);
  return all.filter((entry) => entry.companyId === companyId).sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));
}

export async function getValuationNearMisses(companyId: string): Promise<ValuationNearMiss[]> {
  let all: ValuationNearMiss[] | null = null;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    all = await readFromBlob<ValuationNearMiss[]>(VALUATION_NEAR_MISS_BLOB_PATHNAME);
  }
  if (!all) all = readLocalJson<ValuationNearMiss[]>(LOCAL_NEAR_MISS_PATH, []);
  return all.filter((entry) => entry.companyId === companyId).sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
}

export async function getRevenueAuditLog(companyId: string): Promise<RevenueAuditEntry[]> {
  let all: RevenueAuditEntry[] | null = null;
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    all = await readFromBlob<RevenueAuditEntry[]>(REVENUE_LOG_BLOB_PATHNAME);
  }
  if (!all) all = readLocalJson<RevenueAuditEntry[]>(LOCAL_REVENUE_LOG_PATH, []);
  return all.filter((entry) => entry.companyId === companyId).sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));
}
