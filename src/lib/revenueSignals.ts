import type { Article } from "@/types/article";
import type { Company } from "@/types/company";
import type { CompanyDetail, RevenuePoint } from "@/types/companyDetail";
import { escapeRegex } from "./newsFetcher";
import { parseAmountUsd } from "./valuationSignals";

export const REVENUE_LOG_BLOB_PATHNAME = "revenue-updates-log.json";

export type RevenueSignal = {
  companyId: string;
  amountUsd: number;
  note: string;
  date: string; // ISO date (article's publish date)
  sourceUrl: string;
  sourceName: string;
};

export type RevenueAuditEntry = RevenueSignal & { appliedAt: string };

// `note` doubles as the methodology tag EfficiencyTabs.tsx already reads (it checks for the
// substring "run-rate" / "projected" to classify a row) — writing it here means an
// auto-detected ARR figure gets tagged "Run-rate" in the UI for free, no extra plumbing.
const REVENUE_AMOUNT_PATTERNS: { pattern: RegExp; note: string }[] = [
  {
    pattern: /\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\s+(?:in\s+)?(?:annual recurring revenue|ARR)\b/i,
    note: "Reported ARR (auto-detected, run-rate)",
  },
  {
    pattern: /\bARR\s+of\s+\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\b/i,
    note: "Reported ARR (auto-detected, run-rate)",
  },
  {
    pattern: /\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\s+(?:in\s+)?annualized\s+revenue\b/i,
    note: "Reported annualized revenue (auto-detected, run-rate)",
  },
  {
    pattern: /\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\s+(?:in\s+)?revenue\b/i,
    note: "Reported revenue (auto-detected)",
  },
  {
    pattern: /\brevenue\s+(?:of|hits?|reaches?|tops?)\s+\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\b/i,
    note: "Reported revenue (auto-detected)",
  },
];
const RATIO_MIN = 0.3;
const RATIO_MAX = 4;

// Headline first, body second — same rationale as valuationSignals.ts: a figure stated in
// the headline is almost always current; a body aside is more likely a historical comparison.
function matchRevenueAmount(title: string, haystack: string): { match: RegExpMatchArray; note: string } | null {
  for (const { pattern, note } of REVENUE_AMOUNT_PATTERNS) {
    const match = title.match(pattern);
    if (match) return { match, note };
  }
  for (const { pattern, note } of REVENUE_AMOUNT_PATTERNS) {
    const match = haystack.match(pattern);
    if (match) return { match, note };
  }
  return null;
}

// Same safety posture as extractValuationSignal/evaluateValuationMention: company name must
// be in the headline, the amount must sit in explicit revenue/ARR language, and — once a
// baseline revenue figure exists — the new number must land within 0.3x-4x of it and be
// strictly newer in date. With no baseline yet, there's nothing to sanity-check against, so
// the first-ever extracted figure is accepted as long as the phrase match itself is strict.
export function extractRevenueSignal(
  article: Article,
  company: Company,
  currentDetail: CompanyDetail | undefined
): RevenueSignal | null {
  if (!currentDetail) return null;

  const nameRegex = new RegExp(`\\b${escapeRegex(company.name)}\\b`, "i");
  if (!nameRegex.test(article.title)) return null;

  const haystack = `${article.title}. ${article.summary}`;
  const found = matchRevenueAmount(article.title, haystack);
  if (!found) return null;

  const amountUsd = parseAmountUsd(found.match);
  const latest = [...currentDetail.revenue].sort((a, b) => new Date(a.asOf).getTime() - new Date(b.asOf).getTime()).at(-1);
  if (latest) {
    const ratio = amountUsd / latest.amountUsd;
    if (ratio < RATIO_MIN || ratio > RATIO_MAX) return null;
    if (new Date(article.publishedAt).getTime() <= new Date(latest.asOf).getTime()) return null;
  }

  return {
    companyId: company.id,
    amountUsd,
    note: found.note,
    date: article.publishedAt.slice(0, 10),
    sourceUrl: article.url,
    sourceName: article.sourceName,
  };
}

export function applyRevenueSignal(detail: CompanyDetail, signal: RevenueSignal): CompanyDetail {
  const alreadyRecorded = detail.revenue.some((r) => r.asOf === signal.date && r.amountUsd === signal.amountUsd);
  if (alreadyRecorded) return detail;

  const newPoint: RevenuePoint = {
    amountUsd: signal.amountUsd,
    asOf: signal.date,
    note: signal.note,
    source: "auto-detected",
    sourceUrl: signal.sourceUrl,
  };
  const revenue = [...detail.revenue, newPoint].sort((a, b) => new Date(a.asOf).getTime() - new Date(b.asOf).getTime());
  return { ...detail, revenue };
}

export function scanAndApplyRevenueSignals(
  companiesList: Company[],
  companyDetails: Record<string, CompanyDetail>,
  newsByCompanyId: Record<string, Article[]>
): { changed: boolean; auditEntries: RevenueAuditEntry[] } {
  const auditEntries: RevenueAuditEntry[] = [];
  let changed = false;

  for (const company of companiesList) {
    const before = companyDetails[company.id];
    if (!before) continue;

    let detail = before;
    for (const article of newsByCompanyId[company.id] ?? []) {
      const signal = extractRevenueSignal(article, company, detail);
      if (!signal) continue;
      const after = applyRevenueSignal(detail, signal);
      if (after !== detail) {
        auditEntries.push({ ...signal, appliedAt: new Date().toISOString() });
        detail = after;
      }
    }

    if (detail !== before) {
      companyDetails[company.id] = detail;
      changed = true;
    }
  }

  return { changed, auditEntries };
}
