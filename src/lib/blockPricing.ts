import type { ClarityCompany, ClarityFundingRound } from "@/types/clarity";

// Attio blocks have no price or valuation field: both are written into the free-text Terms (and
// often the Block Name). These read a number only when it is explicitly labelled as a price per
// share or a valuation; anything else stays null rather than being guessed.

const NUM = String.raw`(\d[\d,]*(?:\.\d+)?)`;
// Not "$1.2tn", "$16-18B", "5%" or "$6.5 pre money": those are not prices per share.
const NOT_SCALED = String.raw`(?![\d.,]*\d)(?!(?:\s*[-–]\s*\$?\s*\d[\d.,]*)?\s*(?:[kmbt]|bn|tn|mm|mn|million|billion|trillion)\b)(?!\s*%)(?!\s*(?:pre|post)\b)`;

const PPS_PATTERNS = [
  new RegExp(String.raw`\$?\s*${NUM}\s*(?:pps\b|per\s+share\b|\/\s*sh(?:are|r)?\b)`, "gi"),
  new RegExp(String.raw`\bpps\b\s*(?:is|of|at|[:=@-])?\s*(?:about|approx\.?|~)?\s*\$?\s*${NUM}${NOT_SCALED}`, "gi"),
  new RegExp(String.raw`\b(?:price(?:\s+per\s+share|\s*\/\s*share)?|per\s+share)\s*:\s*(?:about|approx\.?|~)?\s*\$\s*${NUM}${NOT_SCALED}`, "gi"),
  // "10,998 shares × 297.67"
  new RegExp(String.raw`\bshares\s*[×x*]\s*\$?\s*${NUM}${NOT_SCALED}`, "gi"),
];

// Looser wordings, used only when none of the above appear: "@ $64 plus 4/0/0", "All-in PPS to buyer: 77 USD".
const FALLBACK_PPS_PATTERNS = [
  new RegExp(String.raw`\bpps\b[^\n\d$]{0,20}:\s*\$\s*${NUM}${NOT_SCALED}`, "gi"),
  new RegExp(String.raw`\bpps\b[^\n\d$]{0,20}:\s*${NUM}\s*usd\b`, "gi"),
  new RegExp(String.raw`@\s*\$\s*${NUM}${NOT_SCALED}`, "gi"),
];

// Lines quoting some other price (last round, a tender, a competing bid) rather than this block's.
const REFERENCE_LINE = /\b((?<!valuation )reference|last (?:round|pric\w+|tender|raise)|previous|prior|tender (?:priced|at)|discount to|premium to|vs\.?|bid|rumou?red)\b/i;
// A reference inside brackets ("$920B valuation (8% premium to last raise)") only rules out the brackets.
const withoutReferenceAsides = (line: string) =>
  line.replace(/\([^()]*\)/g, (aside) => (REFERENCE_LINE.test(aside) ? " " : aside));
const usableLines = (text: string) =>
  text.split(/\n| [·|] /).map(withoutReferenceAsides).filter((line) => !REFERENCE_LINE.test(line));

// Used when no whole line qualifies: "$7.25 pps, size: $5M, big discount to $9 round" still states its own price.
const usableParts = (text: string) => usableLines(text.replace(/, /g, "\n"));

const toNumber = (s: string) => Number(s.replace(/,/g, ""));

function ppsIn(lines: string[], patterns: RegExp[]): number[] {
  const values: number[] = [];
  for (const line of lines) {
    const found = patterns
      .flatMap((pattern) => [...line.matchAll(pattern)])
      .map((m) => ({ index: m.index ?? 0, value: toNumber(m[1]) }))
      .filter((f) => Number.isFinite(f.value) && f.value > 0)
      .sort((a, b) => a.index - b.index);
    values.push(...found.map((f) => f.value));
  }
  return [...new Set(values)];
}

export function extractPps(terms: string | null, name: string): { pps: number | null; needsCheck: boolean } {
  for (const lines of [usableLines, usableParts]) {
    for (const patterns of [PPS_PATTERNS, FALLBACK_PPS_PATTERNS]) {
      for (const text of [terms, name]) {
        const values = text ? ppsIn(lines(text), patterns) : [];
        if (values.length > 0) return { pps: values[0], needsCheck: values.length > 1 };
      }
    }
  }
  // "mid $50s/sh"
  const tens = `${terms ?? ""}\n${name}`.match(/\bmid[\s-]+\$(\d+)0s\s*(?:\/\s*sh|per\s+share|pps)/i);
  if (tens) return { pps: Number(tens[1]) * 10 + 5, needsCheck: false };
  return { pps: null, needsCheck: false };
}

const SCALE: Record<string, number> = { t: 1e12, tn: 1e12, trillion: 1e12, b: 1e9, bn: 1e9, billion: 1e9, m: 1e6, mm: 1e6, mn: 1e6, million: 1e6 };
const UNIT = String.raw`(tn?|bn?|mm?|mn|trillion|billion|million)\b`;
const BIG_UNIT = String.raw`(tn?|bn?|trillion|billion)\b`;
// Below this an amount next to "valuation" is really the block size.
const MIN_VALUATION = 2e8;

// A dollar amount; a range ("$16-18B") reads as its low end, like price ranges do. Other currencies don't count.
const AMOUNT = String.raw`\$?\s*(?<!(?:eur|gbp|[€£])\s*)(?<![\d.,])${NUM}(?:\s*[-–]\s*\$?\s*\d[\d.,]*)?\s*`;

const LABELLED_VALUATION = [
  new RegExp(String.raw`\bval(?:uation)?\b[^\n$\d]{0,30}${AMOUNT}${UNIT}`, "gi"),
  new RegExp(String.raw`${AMOUNT}${UNIT}[^\n$,;:|\d]{0,12}\b(?:val(?:uation)?|ev)\b`, "gi"),
  new RegExp(String.raw`${AMOUNT}${BIG_UNIT}\s*(?:pre|post)\b`, "gi"),
];
// Unlabelled only when quoted as a price: "@ $965B", "Price: $190B", "$275 per share ($200 BN)",
// "($15B + 5/0)". A bare "$1B" is usually a size.
const QUOTED_VALUATION = [
  new RegExp(String.raw`(?:@|\bat)\s*~?\s*${AMOUNT}${BIG_UNIT}`, "gi"),
  new RegExp(String.raw`\b(?:price|indication)\s*:[^\n$\d]{0,15}${AMOUNT}${BIG_UNIT}`, "gi"),
  new RegExp(String.raw`(?:\bpps|\bper\s+share|\/\s*sh(?:are)?)\b[^\n$\d(]{0,12}\(\s*[~≈]?\s*${AMOUNT}${BIG_UNIT}`, "gi"),
  new RegExp(String.raw`${AMOUNT}${BIG_UNIT}\s*\+\s*\d`, "gi"),
];

function valuationIn(lines: string[], patterns: RegExp[]): number | null {
  for (const line of lines) {
    const first = patterns
      .flatMap((pattern) => [...line.matchAll(pattern)])
      .map((m) => ({ index: m.index ?? 0, value: toNumber(m[1]) * SCALE[m[2].toLowerCase()] }))
      .filter((f) => f.value >= MIN_VALUATION)
      .sort((a, b) => a.index - b.index)[0];
    if (first) return first.value;
  }
  return null;
}

// The overview also talks about other blocks, buyers and rumours; those sentences are not this block's price.
const OTHER_DEAL =
  /\b(separate|overlap|differs|related|same as|demand|interest|buyers?|bids?|pitched|market around|rumou?red|previously|earlier|older|existing|match|report|possibl[ey]|likely|if|withdrawn|not real)\b/i;
const ownSentences = (text: string | null) =>
  (text ?? "").split(/\n|(?<=[.;])\s/).filter((s) => s.trim() && !OTHER_DEAL.test(s));

export function extractValuation(terms: string | null, name: string, overview: string | null = null): number | null {
  for (const lines of [usableLines, usableParts]) {
    for (const patterns of [LABELLED_VALUATION, QUOTED_VALUATION]) {
      for (const text of [terms, name]) {
        const value = text ? valuationIn(lines(text), patterns) : null;
        if (value) return value;
      }
    }
  }
  // "$852 Val": three digits before "val" are billions.
  const bare = terms?.match(/\$(\d{3})\s*val\b/i);
  if (bare) return Number(bare[1]) * 1e9;
  return valuationIn(ownSentences(overview).flatMap(usableLines), LABELLED_VALUATION);
}

/** Block size ÷ number of shares, when the terms give both: "Shares: 306,211 ... Size: $13.37M". */
export function ppsFromShareCount(terms: string | null): number | null {
  const shares = terms?.match(new RegExp(String.raw`\bshares\s*:\s*${NUM}`, "i"));
  const size = terms?.match(new RegExp(String.raw`\bsize\s*:\s*~?\s*\$?\s*${NUM}\s*${UNIT}`, "i"));
  if (!shares || !size) return null;
  return cents((toNumber(size[1]) * SCALE[size[2].toLowerCase()]) / toNumber(shares[1]));
}

const cents = (n: number) => Math.round(n * 100) / 100;

// ---- Prices stated relative to a funding round -------------------------------------------------

export type RoundReference = {
  series: string | null; // "C", "B-1": a named round; null = the latest one
  upcoming: boolean; // the round that was still open when the block was logged
  change: number; // -0.375 = 37.5% below that round
  valuationUsd: number | null; // that round's valuation, when the text gives it ("last $20bn round")
  primary: boolean; // read from "Series E primary": only right if that round was recent
  wording: string;
};

const PERCENT = String.raw`(\d+(?:\.\d+)?)\s*(?:%?\s*[-–]\s*(\d+(?:\.\d+)?))?\s*%`;
const ROUND = String.raw`(?:round|primary|raise|series\s+[a-n]\b)`;
const CHANGE_FROM_ROUND = [
  new RegExp(String.raw`${PERCENT}\s*(?:\([^)]*\)\s*)?(discount|premium|below|above|under|over)\b[^\n;]{0,45}?\b${ROUND}`, "i"),
  new RegExp(String.raw`\b${ROUND}[^\n;.]{0,20}\bat\s+an?\s+${PERCENT}\s*(discount|premium)`, "i"),
  new RegExp(String.raw`(-)\s*${PERCENT}\s*from\s+(?:the\s+)?(?:last|current|latest)\s+round`, "i"),
];
// "Discount: 36% net to the Series E"
const DISCOUNT_FIRST = new RegExp(String.raw`\b(discount|premium)\s*(?:of|:)?\s*[~≈]?\s*${PERCENT}[^\n;%]{0,20}?\bto\b[^\n;%]{0,20}?\b${ROUND}`, "i");
const AT_ROUND = [
  /\bpps\s*:\s*at par\b|\bat par\b/i,
  /\bsame (?:price|pps|terms|valuation)[^\n;.]{0,25}\bas\b[^\n;.]{0,25}\b(?:round|series [a-n]|lead)\b/i,
  /\b(?:last|latest|current|pending|upcoming|new|this|the)[- ](?:primary )?round(?:'s)? (?:price|pricing|valuation|pps)\b/i,
  /\b(?:price|pricing|valuation|pps)\s*:\s*(?:likely |around |at |the )*(?:last |latest |current |pending )?(?:primary )?round\b/i,
  /\bover the (?:last|latest|current) round\b/i,
  /\bat (?:the )?(?:last |latest |current )?round price\b/i,
  /\b(?:based on|at) (?:the )?series [a-n](?:-?\d)? (?:price|pricing|valuation|pps)\b/i,
  /\bpegged to the (?:upcoming|next|current|last) round\b/i,
  /\blast round (?:eur|€|\$)\s*\d/i,
];
// A primary allocation is bought at its round's price, so naming the round names the price.
const PRIMARY_IN_SERIES = [
  /\bseries [a-n](?:-?\d)?\s+(?:primary|extension)\b/i,
  /\bprimary\b[^\n;.]{0,30}\bseries [a-n]\b/i,
];
const NOT_AT_ROUND = /\b(will not|won't|won’t|not do|no chance|discount not stated|exact price unknown|wants?|closer to)\b/i;

/** The round a block's price is tied to ("37.5% below the last round", "same price per share as current Series B"). */
export function findRoundReference(terms: string | null, name: string, overview: string | null): RoundReference | null {
  const own = [...(terms ?? "").split("\n"), name];
  const sentences = [...own, ...ownSentences(overview)].filter((s) => s.trim() && !NOT_AT_ROUND.test(s));
  const all = [terms, name, overview].filter(Boolean).join("\n");
  const build = (sentence: string, change: number): RoundReference => {
    const series = sentence.match(/\bseries\s+([a-n](?:-?\d)?)\b/i) ?? (/\bpar\b/i.test(sentence) ? all.match(/\bseries\s+([a-n](?:-?\d)?)\b/i) : null);
    // Only an amount written as the round's own: "last $20bn round", "upcoming round ... around $60B to $65B".
    const amount = sentence.match(new RegExp(String.raw`(?<!(?:eur|gbp|[€£])\s*)\$\s*${NUM}\s*${BIG_UNIT}(?:\s*(?:to|[-–])\s*\$?\s*${NUM}\s*${BIG_UNIT})?`, "i"));
    const low = amount ? toNumber(amount[1]) * SCALE[amount[2].toLowerCase()] : null;
    const high = amount?.[3] ? toNumber(amount[3]) * SCALE[amount[4].toLowerCase()] : low;
    return {
      series: series ? series[1].toUpperCase() : null,
      upcoming: /\b(upcoming|pending|next)\b/i.test(sentence),
      change,
      valuationUsd: low !== null && high !== null ? (low + high) / 2 : null,
      primary: false,
      wording: sentence.replace(/^[\s-]+/, "").trim(),
    };
  };
  for (const s of sentences) {
    const from = s.match(CHANGE_FROM_ROUND[0]) ?? s.match(CHANGE_FROM_ROUND[1]);
    if (from) {
      const size = (Number(from[1]) + Number(from[2] ?? from[1])) / 200;
      return build(s, /discount|below|under/i.test(from[3]) ? -size : size);
    }
    const first = s.match(DISCOUNT_FIRST);
    if (first) {
      const size = (Number(first[2]) + Number(first[3] ?? first[2])) / 200;
      return build(s, /discount/i.test(first[1]) ? -size : size);
    }
    const minus = s.match(CHANGE_FROM_ROUND[2]);
    if (minus) return build(s, -Number(minus[2]) / 100);
  }
  // "At a discount to the current round", without saying how much, is not a price.
  if (own.some((s) => /\bdiscount\b/i.test(s) && !/\d\s*%/.test(s) && /\bround\b/i.test(s))) return null;
  for (const s of sentences) if (AT_ROUND.some((p) => p.test(s))) return build(s, 0);
  for (const s of own) if (PRIMARY_IN_SERIES.some((p) => p.test(s))) return { ...build(s, 0), valuationUsd: null, primary: true };
  return null;
}

/** What the notes say the new round itself is worth ("14.3% discount to $15B primary", "final primary valuation $15B"). Only believed near the block's own valuation: "$1B primary" is a size. */
export function statedPrimary(terms: string | null, name: string, valuationUsd: number | null): number | null {
  if (valuationUsd === null) return null;
  const patterns = [
    new RegExp(String.raw`\$\s*${NUM}\s*${BIG_UNIT}\s*(?:primary|round)\b`, "gi"),
    new RegExp(String.raw`\b(?:primary|new|current|last|latest)\s+(?:round\s+)?(?:valuation|round|price)[^\n$\d]{0,12}\$\s*${NUM}\s*${BIG_UNIT}`, "gi"),
    new RegExp(String.raw`\bseries\s+[a-n]\b[^\n$\d]{0,8}\$\s*${NUM}\s*${BIG_UNIT}`, "gi"),
  ];
  for (const pattern of patterns)
    for (const m of `${terms ?? ""}\n${name}`.matchAll(pattern)) {
      const value = toNumber(m[1]) * SCALE[m[2].toLowerCase()];
      if (value >= valuationUsd / 2 && value <= valuationUsd * 2.5) return value;
    }
  return null;
}

const seriesOf = (r: ClarityFundingRound) => r.roundType?.match(/\bseries\s+([a-n](?:-?\d)?)\b/i)?.[1].toUpperCase() ?? null;

/** The funding round a reference points at, as things stood on the day the block was logged. */
export function resolveRound(ref: RoundReference, rounds: ClarityFundingRound[], blockDate: string): ClarityFundingRound | null {
  const day = blockDate.slice(0, 10);
  const usable = rounds
    .filter((r) => r.date && (r.pricePerShareUsd || r.valuationUsd))
    .sort((a, b) => a.date!.localeCompare(b.date!));
  if (ref.series) {
    const letter = ref.series[0];
    const named = usable.filter((r) => seriesOf(r) === ref.series);
    const round = (named.length ? named : usable.filter((r) => seriesOf(r)?.[0] === letter)).at(-1) ?? null;
    const stale = round && ref.primary && Math.abs(Date.parse(day) - Date.parse(round.date!)) > 270 * 86_400_000;
    return stale ? null : round;
  }
  if (ref.upcoming) return usable.find((r) => r.date! > day) ?? null;
  // Deals quote a round weeks before it is announced: when the last one on file is old, the one just after counts.
  const last = usable.filter((r) => r.date! <= day).at(-1) ?? null;
  const next = usable.find((r) => r.date! > day);
  const days = (r: ClarityFundingRound) => Math.abs(Date.parse(day) - Date.parse(r.date!)) / 86_400_000;
  return next && days(next) <= 60 && (!last || days(last) > 180) ? next : last;
}

/** For a block bought into a round whose valuation was never published: the market price when that round closed. */
export function priceAtOpenRound(company: ClarityCompany | undefined, blockDate: string): { pps: number; round: ClarityFundingRound } | null {
  const round = company?.fundingRounds[0];
  if (!company || !round?.date || round.valuationUsd || Math.abs(Date.parse(blockDate) - Date.parse(round.date)) > 45 * 86_400_000) return null;
  const point = company.priceHistory.find((p) => p.date >= round.date!);
  return point && Date.parse(point.date) - Date.parse(round.date) < 45 * 86_400_000 ? { pps: point.price, round } : null;
}

// For blocks that state only a valuation. Share count = valuation / price per share of a priced
// round (the latest one before the block was logged, else the earliest after), and the block's
// price = its valuation / that share count. An estimate: shares issued since that round, and
// valuations quoted pre- vs post-money, both shift it.
export function estimatePps(
  valuationUsd: number,
  rounds: ClarityFundingRound[],
  blockDate: string
): { pps: number; round: ClarityFundingRound; shares: number } | null {
  const priced = rounds
    .filter((r) => r.date && r.valuationUsd && r.pricePerShareUsd)
    .sort((a, b) => a.date!.localeCompare(b.date!));
  const day = blockDate.slice(0, 10);
  const round = priced.filter((r) => r.date! <= day).at(-1) ?? priced[0];
  if (!round) return null;
  const shares = round.valuationUsd! / round.pricePerShareUsd!;
  return { pps: cents(valuationUsd / shares), round, shares };
}

/** Share count for companies with no priced round: what the site quoting the price says the company is worth at that
 *  price, else the last round's valuation ÷ the market price at the time. Rougher than estimatePps. */
export function sharesFromMarketPrice(company: ClarityCompany | undefined): { shares: number; how: string } | null {
  if (!company?.latestPpsUsd) return null;
  if (company.impliedShares) return { shares: company.impliedShares, how: "from the market price and the valuation it implies" };
  const round = company.fundingRounds.find((r) => r.date && r.valuationUsd);
  if (!round) return null;
  // An old round, or a price that has moved a lot since (often a stock split), says little about today's share count.
  const asOf = company.ppsAsOf ?? company.priceHistory.at(-1)?.date;
  if (asOf && Date.parse(asOf) - Date.parse(round.date!) > 548 * 86_400_000) return null;
  const price = company.priceHistory.filter((p) => p.date <= round.date!).at(-1)?.price ?? company.priceHistory[0]?.price ?? company.latestPpsUsd;
  if (Math.max(price, company.latestPpsUsd) > 5 * Math.min(price, company.latestPpsUsd)) return null;
  return { shares: round.valuationUsd! / price, how: `rough: the ${round.roundType ?? "last round"} valuation ÷ the market price` };
}
