import type { Article } from "@/types/article";
import type { Company } from "@/types/company";
import type { CompanyDetail, FundingRound } from "@/types/companyDetail";
import { escapeRegex } from "./newsFetcher";

export const VALUATION_LOG_BLOB_PATHNAME = "valuation-updates-log.json";
export const VALUATION_NEAR_MISS_BLOB_PATHNAME = "valuation-near-misses-log.json";
export const VALUATION_LOG_MAX_ENTRIES = 500;

export type ValuationSignal = {
  companyId: string;
  kind: "funding-round" | "valuation";
  valuationUsd: number;
  roundLabel?: string;
  date: string; // ISO date (article's publish date)
  sourceUrl: string;
  sourceName: string;
};

export type ValuationAuditEntry = ValuationSignal & {
  appliedAt: string;
  previousValuationUsd: number;
};

// A dollar figure that mentioned this company by name and used valuation language, but fell
// outside the sanity band — logged (not applied) so a genuinely-missed update is visible
// instead of silently vanishing, without ever risking a wrong number getting written.
export type ValuationNearMiss = {
  companyId: string;
  reason: "ratio-out-of-band";
  parsedValuationUsd: number;
  currentConsensusValuationUsd: number;
  sourceUrl: string;
  sourceName: string;
  date: string;
  detectedAt: string;
};

export type ValuationEvaluation =
  | { outcome: "signal"; signal: ValuationSignal }
  | { outcome: "near-miss"; nearMiss: ValuationNearMiss }
  | { outcome: "none" };

// Anchored on a valuation PHRASE, not just "the first dollar figure in the text" — a headline
// like "raises $5 billion Series G at $50 billion valuation" mentions two dollar amounts, and
// only the second one ($50B) is the valuation. Matching the raise amount by mistake would
// either get rejected by the sanity band (if the raise is much smaller) or, worse, silently
// accepted as a wrong valuation (if it happens to land in-band) — so the amount is only ever
// taken from text that explicitly ties it to a valuation phrase.
const VALUATION_AMOUNT_PATTERNS = [
  /\bvalu(?:ed at|ation of)\s+\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\b/i,
  /\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\s+(?:post-money\s+)?valuation\b/i,
  /\bnow worth\s+\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\b/i,
  /\bvaluation\s+(?:jumps?|rises?|climbs?|surges?|soars?|grows?|doubles?|triples?|rockets?|hits?|reaches?)\s+to\s+\$(\d+(?:\.\d+)?)\s*(trillion|billion|million)\b/i,
];
const ROUND_LABEL_REGEX = /\b(pre-seed|seed(?:\s+round|\s+funding)?|series\s+[a-h])\b/i;
const FUNDING_VERB_REGEX = /\b(raise[sd]?|raising|closes|secures|lands|banks)\b/i;
const RATIO_MIN = 0.3;
const RATIO_MAX = 4;

// Headline first, body second: a headline-stated figure is almost always the CURRENT
// valuation, while the body often contains a historical aside for comparison ("...was
// valued at $5 billion a year ago") that would otherwise win just by appearing in an
// earlier pattern's match position within the combined text.
function matchValuationAmount(title: string, haystack: string): RegExpMatchArray | null {
  for (const pattern of VALUATION_AMOUNT_PATTERNS) {
    const match = title.match(pattern);
    if (match) return match;
  }
  for (const pattern of VALUATION_AMOUNT_PATTERNS) {
    const match = haystack.match(pattern);
    if (match) return match;
  }
  return null;
}

export function parseAmountUsd(match: RegExpMatchArray): number {
  const value = parseFloat(match[1]);
  const multiplier = match[2].toLowerCase() === "trillion" ? 1e12 : match[2].toLowerCase() === "billion" ? 1e9 : 1e6;
  return Math.round(value * multiplier);
}

function normalizeRoundLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

// Only trusts a dollar figure that's unambiguously about THIS company: the name must be in
// the headline (not just the body — a passing mention elsewhere isn't enough to act on), and
// the figure must sit in an article that also uses valuation language. A sanity band against
// the company's current consensus valuation guards against the regex picking up an unrelated
// dollar figure from the same article — out-of-band results are reported as a near-miss
// (for visibility) but never applied, clamped, or guessed.
export function evaluateValuationMention(
  article: Article,
  company: Company,
  currentDetail: CompanyDetail | undefined
): ValuationEvaluation {
  if (!currentDetail) return { outcome: "none" };

  const nameRegex = new RegExp(`\\b${escapeRegex(company.name)}\\b`, "i");
  if (!nameRegex.test(article.title)) return { outcome: "none" };

  const haystack = `${article.title}. ${article.summary}`;
  const amountMatch = matchValuationAmount(article.title, haystack);
  if (!amountMatch) return { outcome: "none" };

  const valuationUsd = parseAmountUsd(amountMatch);
  const ratio = valuationUsd / currentDetail.consensusValuationUsd;
  if (ratio < RATIO_MIN || ratio > RATIO_MAX) {
    return {
      outcome: "near-miss",
      nearMiss: {
        companyId: company.id,
        reason: "ratio-out-of-band",
        parsedValuationUsd: valuationUsd,
        currentConsensusValuationUsd: currentDetail.consensusValuationUsd,
        sourceUrl: article.url,
        sourceName: article.sourceName,
        date: article.publishedAt.slice(0, 10),
        detectedAt: new Date().toISOString(),
      },
    };
  }

  const isFundingRound = FUNDING_VERB_REGEX.test(haystack) && ROUND_LABEL_REGEX.test(haystack);
  const roundLabelMatch = haystack.match(ROUND_LABEL_REGEX)?.[0];

  return {
    outcome: "signal",
    signal: {
      companyId: company.id,
      kind: isFundingRound ? "funding-round" : "valuation",
      valuationUsd,
      roundLabel: isFundingRound && roundLabelMatch ? normalizeRoundLabel(roundLabelMatch) : undefined,
      date: article.publishedAt.slice(0, 10),
      sourceUrl: article.url,
      sourceName: article.sourceName,
    },
  };
}

// Applies a signal to a CompanyDetail, returning the SAME object reference when nothing
// actually changes (already-recorded round, stale date, identical value) — callers rely on
// reference equality to decide whether a Blob write + audit log entry is needed, so repeatedly
// re-scanning the same stored articles on every cron run stays a no-op instead of spamming it.
export function applyValuationSignal(detail: CompanyDetail, signal: ValuationSignal): CompanyDetail {
  if (signal.kind === "valuation") {
    if (new Date(signal.date).getTime() <= new Date(detail.consensusAsOf).getTime()) return detail;
    if (signal.valuationUsd === detail.consensusValuationUsd) return detail;
    return { ...detail, consensusValuationUsd: signal.valuationUsd, consensusAsOf: signal.date };
  }

  const alreadyRecorded = detail.fundingRounds.some((r) => r.label === signal.roundLabel && r.date === signal.date);
  if (alreadyRecorded) return detail;

  const newRound: FundingRound = {
    label: signal.roundLabel ?? "Reported round",
    date: signal.date,
    valuationUsd: signal.valuationUsd,
    source: "auto-detected",
    sourceUrl: signal.sourceUrl,
  };
  const fundingRounds = [...detail.fundingRounds, newRound].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  const isNewLatest = fundingRounds[fundingRounds.length - 1] === newRound;
  if (!isNewLatest) {
    // A previously-unrecorded round, but an older one — worth keeping on the timeline, but it
    // shouldn't move "last round" or the consensus valuation forward.
    return { ...detail, fundingRounds };
  }

  const movesConsensusForward = new Date(signal.date).getTime() > new Date(detail.consensusAsOf).getTime();
  return {
    ...detail,
    fundingRounds,
    lastRoundValuationUsd: signal.valuationUsd,
    lastRoundLabel: newRound.label,
    lastRoundDate: signal.date,
    consensusValuationUsd: movesConsensusForward ? signal.valuationUsd : detail.consensusValuationUsd,
    consensusAsOf: movesConsensusForward ? signal.date : detail.consensusAsOf,
  };
}

// Shared by the cron route and the local manual script — re-scans each company's full
// (already-fetched, already-paid-for) article list for a valuation/funding signal, no new
// API calls. Mutates `companyDetails` in place (same object, updated entries) and returns
// what changed so the caller can decide whether a write-back is needed.
export function scanAndApplyValuationSignals(
  companiesList: Company[],
  companyDetails: Record<string, CompanyDetail>,
  newsByCompanyId: Record<string, Article[]>
): { changed: boolean; auditEntries: ValuationAuditEntry[]; nearMisses: ValuationNearMiss[] } {
  const auditEntries: ValuationAuditEntry[] = [];
  const nearMisses: ValuationNearMiss[] = [];
  let changed = false;

  for (const company of companiesList) {
    const before = companyDetails[company.id];
    if (!before) continue;

    let detail = before;
    for (const article of newsByCompanyId[company.id] ?? []) {
      const evaluation = evaluateValuationMention(article, company, detail);
      if (evaluation.outcome === "near-miss") {
        nearMisses.push(evaluation.nearMiss);
        continue;
      }
      if (evaluation.outcome !== "signal") continue;

      const after = applyValuationSignal(detail, evaluation.signal);
      if (after !== detail) {
        auditEntries.push({
          ...evaluation.signal,
          appliedAt: new Date().toISOString(),
          previousValuationUsd: detail.consensusValuationUsd,
        });
        detail = after;
      }
    }

    if (detail !== before) {
      companyDetails[company.id] = detail;
      changed = true;
    }
  }

  return { changed, auditEntries, nearMisses };
}

// Near-misses have no idempotency guard of their own (unlike applied signals, which no-op via
// reference equality) — the same stale out-of-band article would otherwise get re-logged on
// every single cron run. Dedupe by (companyId, sourceUrl) before appending to the stored log.
export function dedupeNearMisses(existing: ValuationNearMiss[], incoming: ValuationNearMiss[]): ValuationNearMiss[] {
  const seen = new Set(existing.map((m) => `${m.companyId}::${m.sourceUrl}`));
  const deduped = incoming.filter((m) => !seen.has(`${m.companyId}::${m.sourceUrl}`));
  return [...existing, ...deduped];
}
