import type { ClarityFundingRound } from "@/types/clarity";

// Attio blocks have no price or valuation field: both are written into the free-text Terms (and
// often the Block Name). These read a number only when it is explicitly labelled as a price per
// share or a valuation; anything else stays null rather than being guessed.

const NUM = String.raw`(\d[\d,]*(?:\.\d+)?)`;
// Not "$1.2tn", "$16-18B", "5%" or "$6.5 pre money": those are not prices per share.
const NOT_SCALED = String.raw`(?![\d.,]*\d)(?!(?:\s*[-–]\s*\$?\s*\d[\d.,]*)?\s*(?:[kmbt]|bn|tn|mm|mn|million|billion|trillion)\b)(?!\s*%)(?!\s*(?:pre|post)\b)`;

const PPS_PATTERNS = [
  new RegExp(String.raw`\$?\s*${NUM}\s*(?:pps\b|per\s+share\b|\/\s*sh(?:are|r)?\b)`, "gi"),
  new RegExp(String.raw`\bpps\b\s*(?:is|of|at|[:=@-])?\s*(?:about|approx\.?|~)?\s*\$?\s*${NUM}${NOT_SCALED}`, "gi"),
  new RegExp(String.raw`\b(?:price(?:\s+per\s+share)?|per\s+share)\s*:\s*(?:about|approx\.?|~)?\s*\$\s*${NUM}${NOT_SCALED}`, "gi"),
];

// Looser wordings, used only when none of the above appear: "@ $64 plus 4/0/0", "All-in PPS to buyer: 77 USD".
const FALLBACK_PPS_PATTERNS = [
  new RegExp(String.raw`\bpps\b[^\n\d$]{0,20}:\s*\$\s*${NUM}${NOT_SCALED}`, "gi"),
  new RegExp(String.raw`\bpps\b[^\n\d$]{0,20}:\s*${NUM}\s*usd\b`, "gi"),
  new RegExp(String.raw`@\s*\$\s*${NUM}${NOT_SCALED}`, "gi"),
];

// Lines quoting some other price (last round, a tender, a competing bid) rather than this block's.
const REFERENCE_LINE = /\b(reference|last (?:round|pric\w+|tender|raise)|previous|prior|tender (?:priced|at)|discount to|premium to|vs\.?|bid|rumou?red)\b/i;
// A reference inside brackets ("$920B valuation (8% premium to last raise)") only rules out the brackets.
const withoutReferenceAsides = (line: string) =>
  line.replace(/\([^()]*\)/g, (aside) => (REFERENCE_LINE.test(aside) ? " " : aside));
const usableLines = (text: string) =>
  text.split(/\n| [·|] /).map(withoutReferenceAsides).filter((line) => !REFERENCE_LINE.test(line));

const toNumber = (s: string) => Number(s.replace(/,/g, ""));

function ppsIn(text: string, patterns: RegExp[]): number[] {
  const values: number[] = [];
  for (const line of usableLines(text)) {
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
  for (const patterns of [PPS_PATTERNS, FALLBACK_PPS_PATTERNS]) {
    for (const text of [terms, name]) {
      const values = text ? ppsIn(text, patterns) : [];
      if (values.length > 0) return { pps: values[0], needsCheck: values.length > 1 };
    }
  }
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
];
// Unlabelled only when quoted as a price: "@ $965B", "Price: $190B", "$275 per share ($200 BN)",
// "($15B + 5/0)". A bare "$1B" is usually a size.
const QUOTED_VALUATION = [
  new RegExp(String.raw`(?:@|\bat)\s*~?\s*${AMOUNT}${BIG_UNIT}`, "gi"),
  new RegExp(String.raw`\b(?:price|indication)\s*:[^\n$\d]{0,15}${AMOUNT}${BIG_UNIT}`, "gi"),
  new RegExp(String.raw`(?:\bpps|\bper\s+share|\/\s*sh(?:are)?)\b[^\n$\d(]{0,12}\(\s*[~≈]?\s*${AMOUNT}${BIG_UNIT}`, "gi"),
  new RegExp(String.raw`${AMOUNT}${BIG_UNIT}\s*\+\s*\d`, "gi"),
];

export function extractValuation(terms: string | null, name: string): number | null {
  for (const patterns of [LABELLED_VALUATION, QUOTED_VALUATION]) {
    for (const text of [terms, name]) {
      for (const line of text ? usableLines(text) : []) {
        const first = patterns
          .flatMap((pattern) => [...line.matchAll(pattern)])
          .map((m) => ({ index: m.index ?? 0, value: toNumber(m[1]) * SCALE[m[2].toLowerCase()] }))
          .filter((f) => f.value >= MIN_VALUATION)
          .sort((a, b) => a.index - b.index)[0];
        if (first) return first.value;
      }
    }
  }
  return null;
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
  return { pps: Math.round((valuationUsd / shares) * 100) / 100, round, shares };
}
