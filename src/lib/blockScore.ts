import type { Block } from "@/types/block";
import type { DeskBuyer, DeskGroup, DeskScore, PriceCall } from "@/types/dealDesk";

// How the Deal Desk scores a block. Attio has no fields for structure or fees, so both are read from the terms.
// The points are a judgement, not learned from results (only four blocks are marked Sold): change them here.
const POINTS = { price: 30, buyers: 25, structure: 10, fees: 10, complete: 15, fresh: 10 };
const PRIORITY_SCORE = 70;
const MAX_ABOVE = 0.15; // further above the market price and the newest round than this is too expensive
const TOO_GOOD = -0.5; // cheaper than this is more likely a mistake than a bargain
const DAY = 86_400_000;
/** Old blocks are of no use to the team: one not added or updated within this many days is left out. */
export const RECENT_DAYS = 30;

const STRUCTURES: { label: string; points: number; pattern: RegExp }[] = [
  { label: "L3", points: 0, pattern: /\bL3\b|\bthird[- ]layer/i },
  { label: "L2", points: 4, pattern: /\bL2\b|\b(?:second|double|two)[- ]layer/i },
  { label: "L1", points: 8, pattern: /\bL1\b|\b1L\b|\b(?:single|first)[- ]layer|\blayer (?:1|one)\b|\bSL 0\/0/i },
  { label: "LP swap", points: 5, pattern: /\bLP (?:interest )?swap\b/i },
  { label: "Forward", points: 2, pattern: /\bforward\b/i },
];
const BELOW_ROUND = /\bdiscount\b[^\n]{0,30}\b(?:series|round)\b|%\s*(?:below|under|off)\b[^\n]{0,15}\b(?:series|round)\b/i;
const NEW_ROUND = /\b(?:upcoming|new|next) (?:primary|round)\b|\bsecond close\b/i;
const DIRECT = /\bL0\b|\bDTC\b|\bcap[- ]?table\b|\bon cap\b|\bstraight to cap\b|\bdirect (?:shares?|transfer|purchase|secondary|allocation|common|preferred)\b|\b(?:structure|transfer)\s*:\s*direct\b/i;

export function readStructure(text: string): { label: string; points: number } | null {
  const t = text.replace(/\bnot an? direct[^\n,;.]*/gi, " ").replace(/\b(?:structure|layer)[^\n:]{0,20}:\s*unknown[^\n]*/gi, " ");
  const named = STRUCTURES.find((s) => s.pattern.test(t));
  if (named) return named;
  if (DIRECT.test(t)) return /\bSPV\b/i.test(t) ? { label: "L1", points: 8 } : { label: "Direct", points: 10 };
  return /\bSPV\b/i.test(t) ? { label: "SPV, layer not stated", points: 5 } : null;
}

export type Fees = { upfront: number; management: number; carry: number; label: string };

const PART = String.raw`(\d{1,2}(?:\.\d+)?)\s*%?`;
// Upfront / management / carry, e.g. "5/0/10". The bounds keep dates ("12/17/26") out.
const THREE = new RegExp(String.raw`(?<![\d/.])${PART}\s*/\s*${PART}\s*/\s*${PART}(?![\d/])`, "g");
const TWO = new RegExp(String.raw`(?:\bfees?\b[^\n\d]{0,12}|\bcharge\b[^\n\d]{0,6}|\bstructure\b[^\n\d]{0,6})${PART}\s*/\s*${PART}(?![\d/])`, "i");
const UPFRONT = new RegExp(
  String.raw`${PART}\s*(?:upfront|access|one[- ]time|advisory|placement)\b|\b(?:upfront|access)\s+fee[^\n\d]{0,12}:?\s*${PART}|\bone-time\s*${PART}|\bfees?\s*:\s*[~≈]?\s*(\d{1,2}(?:\.\d+)?)\s*%(?!\s*(?:\/|man|mgmt|carry))`,
  "i"
);
const MANAGEMENT = new RegExp(String.raw`${PART}\s*(?:management|mgmt)\b|\b(?:management|mgmt)(?: fee)?\s*:\s*${PART}`, "i");
const CARRY = new RegExp(String.raw`(\d{1,2})\s*%\s*carry\b|\bcarry\s*:\s*(\d{1,2})\s*%`, "i");
const firstNumber = (text: string, pattern: RegExp) => {
  const found = text.match(pattern)?.slice(1).find((g) => g !== undefined);
  return found === undefined ? null : Number(found);
};

export function readFees(text: string): Fees | null {
  for (const m of text.replace(/(?<![\d-])(\d{1,2})-(\d)-(\d{1,2})(?![\d-])/g, "$1/$2/$3").matchAll(THREE)) {
    const [upfront, management, carry] = m.slice(1, 4).map(Number);
    if (upfront <= 30 && management <= 5 && carry <= 30) return { upfront, management, carry, label: `${m[1]}/${m[2]}/${m[3]}` };
  }
  const upfront = firstNumber(text, UPFRONT);
  const two = text.match(TWO) ?? text.match(/(?<![\d/.])(0)\s*\/\s*(0)(?![\d/])/);
  if (two && Number(two[1]) <= 5 && Number(two[2]) <= 30)
    return { upfront: upfront ?? 0, management: Number(two[1]), carry: Number(two[2]), label: `${upfront ? `${upfront}% upfront, ` : ""}${two[1]}/${two[2]}` };
  const management = firstNumber(text, MANAGEMENT);
  const carry = firstNumber(text, CARRY);
  if (upfront === null && management === null && carry === null) return null;
  if ((upfront ?? 0) > 30 || (management ?? 0) > 5) return null;
  const label = [upfront !== null && `${upfront}% upfront`, management !== null && `${management}% management`, carry !== null && `${carry}% carry`];
  return { upfront: upfront ?? 0, management: management ?? 0, carry: carry ?? 0, label: label.filter(Boolean).join(", ") };
}

/** What a share costs the buyer: the stated all-in price, else the price plus the upfront fee. */
export function costOf(pps: number, text: string, upfront: number): { cost: number; allIn: boolean } {
  let allIn = false;
  for (const line of text.split("\n")) {
    if (!/\ball[- ]in\b/i.test(line)) continue;
    // Both orders: "all in: $105" and "$110.50 PPS all-in". Not valuations ("$20B").
    const near = [/\ball[- ]in\b[^\n$]{0,25}\$\s*(\d[\d,]*(?:\.\d+)?)(?![\d.]|\s*[bmt])/gi, /\$\s*(\d[\d,]*(?:\.\d+)?)(?![\d.]|\s*[bmt])[^\n$]{0,14}\ball[- ]in\b/gi];
    const stated = near.flatMap((order) => [...line.matchAll(order)].map((m) => Number(m[1].replace(/,/g, "")))).find((n) => n >= pps && n <= pps * 1.35);
    if (stated) return { cost: stated, allIn: true };
    // "Upfront fee all-in: 9%" is about the fee, not the price.
    if (!/fees?\b|upfront|carry/i.test(line) || /valuation all[- ]in|all[- ]in (?:valuation|price|pps)/i.test(line)) allIn = true;
  }
  return { cost: allIn ? pps : pps * (1 + upfront / 100), allIn };
}

/** The newest date in notes like "Update Tue 12/8", which carry no year. */
export function lastActivity(added: string, notes: (string | null)[], now: number): string {
  let newest = Date.parse(added);
  // "Update Tue 12/8", "Latest (12/2)", or a line that starts with the date: "- 12/17: seller states...". Not fees ("10/0/0:").
  for (const m of notes.join("\n").matchAll(/(?:\b(?:update|latest)[^\n\d]{0,12}|^[-•*\s]*)(\d{1,2})\/(\d{1,2})\b(?!\s*\/\s*\d\b)/gim)) {
    if (Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) < 1 || Number(m[2]) > 31) continue;
    for (const year of [new Date(now).getUTCFullYear(), new Date(now).getUTCFullYear() - 1]) {
      const at = Date.UTC(year, Number(m[1]) - 1, Number(m[2]));
      if (at <= now && at > newest) newest = at;
    }
  }
  return new Date(newest).toISOString();
}

const clamp = (n: number, max: number) => Math.round(Math.max(0, Math.min(max, n)));
const pct = (n: number) => `${Math.round(Math.abs(n) * 100)}%`;

export type ScoreInput = {
  block: Block;
  activeAt: string; // from lastActivity
  marketPps: number | null;
  marketNote: string | null; // set when the market price can't be compared with this block
  marketRange: { low: number; high: number } | null; // set when the sites are too far apart to say what the market price is
  oneSource: boolean; // the market price comes from a single outside source
  round: { diff: number; closed: boolean; stated: boolean } | null; // against the newest round, when that is recent; stated = only the seller says so
  listed: boolean;
  buyers: DeskBuyer[];
  fromTeam: boolean; // posted by our own team: the real source is not recorded
  now: number;
};

export function scoreBlock({ block, activeAt, marketPps, marketNote, marketRange, oneSource, round: given, listed, buyers, fromTeam, now }: ScoreInput) {
  const text = `${block.name}\n${block.terms ?? ""}`;
  // The name and the structure line describe this block; the rest may mention other blocks ("an L2 cleared at $100").
  const structureLine = block.terms?.match(/^[-•*\s]*(?:structure|layer)[^\n:]{0,20}:[^\n]*/gim)?.join("\n") ?? "";
  const structure = readStructure(block.name) ?? readStructure(structureLine) ?? readStructure(text);
  const fees = readFees(text);
  const days = Math.max(0, Math.floor((now - Date.parse(activeAt)) / DAY));
  const checks: string[] = [];

  const { cost: costPps, allIn } = block.pps === null ? { cost: null, allIn: false } : costOf(block.pps, text, fees?.upfront ?? 0);
  const comparable = costPps !== null && marketPps !== null && !marketNote && !listed;
  const vsMarket = comparable && !marketRange ? costPps / marketPps - 1 : null;
  const unclear = comparable ? marketRange : null;
  const round = listed ? null : given;
  // Two comparisons, never mixed into one number: each has to hold by itself.
  const parts = [
    { what: "market", diff: vsMarket },
    { what: "the newest round", diff: round?.diff ?? null },
  ].filter((p): p is { what: string; diff: number } => p.diff !== null);
  const diffs = parts.map((p) => p.diff);
  const words = parts.map((p) => `${Math.abs(p.diff) < 0.005 ? "level with" : `${pct(p.diff)} ${p.diff < 0 ? "below" : "above"}`} ${p.what}`).join(", ");
  const dear = diffs.filter((d) => d > MAX_ABOVE).length;
  const disagree = dear > 0 && dear < diffs.length;
  // Above the market but not above the newest round: the market price has usually not caught up yet.
  const lagging = disagree && vsMarket !== null && vsMarket > MAX_ABOVE;
  const tooGood = diffs.some((d) => d < TOO_GOOD);
  const farOff = vsMarket !== null && vsMarket > 2;
  // The notes call it a discount to a round we know nothing about, while our market price calls it dear.
  const disputed = round === null && vsMarket !== null && vsMarket > MAX_ABOVE && BELOW_ROUND.test(text);
  if (disputed) checks.push("The notes say it is cheaper than the last round, but it is above our market price. That price may be behind the new round: compare by hand.");
  if (lagging)
    checks.push(
      `Above the market price, but ${round!.diff < -0.005 ? `${pct(round!.diff)} below` : round!.diff > 0.005 ? `only ${pct(round!.diff)} above` : "level with"} the newest round${round!.closed ? "" : round!.stated ? " (the seller's word, not confirmed)" : " (reported, not closed yet)"}. The market price may not have caught up: confirm the round before you offer it.`
    );
  // "Upcoming primary at $25B": the price of a round nobody has reported.
  const unseen = round === null && vsMarket !== null && vsMarket > MAX_ABOVE && NEW_ROUND.test(text);
  if (unseen) checks.push("The notes say this is the price of a new round, but we found no news of that round. Ask for proof, such as the term sheet.");
  const single = oneSource && round === null && vsMarket !== null && Math.abs(vsMarket) > MAX_ABOVE;
  if (single) checks.push("Only one source for the market price, and it is far from this block. Get a second price before you decide.");
  if (disagree && !lagging) checks.push("In line with the market price, but well above the newest round. Find out why buyers now pay more than that round before you offer it.");
  if (unclear) checks.push(`The sites don't agree on the price: they say $${unclear.low.toFixed(2)} to $${unclear.high.toFixed(2)}. Ask for a recent trade before you decide.`);
  const unconfirmed = vsMarket === null && round !== null && !round.closed;
  if (unconfirmed && !unclear) checks.push(`The only price to compare with is a round that is ${round.stated ? "the seller's word" : "reported but not closed"}. Confirm the round first.`);
  if (marketNote && block.pps !== null) checks.push(marketNote);
  if (tooGood) checks.push(`${pct(Math.min(...diffs))} below what others pay is unusually cheap. Check the price, share class and stock splits.`);
  if (farOff) checks.push("The price is more than three times the market. It may be a typo or from before a stock split.");
  if (block.priceNeedsCheck) checks.push("The terms give more than one price.");
  if (block.classification === "Unconfirmed") checks.push("Marked Unconfirmed in Attio.");

  if (block.pps !== null && marketPps === null && round === null && !listed) checks.push("We have no recent market price for this company, so compare the price by hand.");

  const scores: DeskScore[] = [];
  const add = (label: string, max: number, got: number, why: string) => scores.push({ label, max, got: clamp(got, max), why });

  const call: PriceCall =
    unclear || disagree || tooGood || farOff || disputed || unseen || single || unconfirmed ? "check"
    : !diffs.length ? "none"
    : dear ? "expensive"
    : Math.max(...diffs) < 0.005 ? "good"
    : "close";
  // By the less favourable of the two: level = half the points; 20% cheaper = all of them; 20% dearer = none. Still to be checked = a third.
  const feeWords = allIn ? " (all-in price)" : fees?.upfront ? ` (with the ${fees.upfront}% upfront fee)` : "";
  const why = words.charAt(0).toUpperCase() + words.slice(1);
  if (call === "none") add("Price", POINTS.price, 0, block.pps === null && block.valuationUsd === null ? "No price" : listed ? "Now a public company" : "Nothing recent to compare the price with");
  else if (call === "check") add("Price", POINTS.price, POINTS.price / 3, `${unclear ? "The sites don't agree on the price" : why}: to be checked`);
  else add("Price", POINTS.price, (POINTS.price / 2) * (1 - Math.max(...diffs) / 0.2), why + feeWords);
  // New interest counts more than old: an active buyer is worth 5 points when recent and 2 when not, any other 1 and 0.5.
  const points = (active: boolean) => buyers.filter((b) => b.active === active).reduce((sum, b) => sum + (active ? (b.recent ? 5 : 2) : b.recent ? 1 : 0.5), 0);
  const recent = buyers.filter((b) => b.recent).length;
  const activeCount = buyers.filter((b) => b.active).length;
  add(
    "Buyers",
    POINTS.buyers,
    Math.min(15, points(true)) + Math.min(10, points(false)),
    buyers.length ? `${recent} recent, ${buyers.length - recent} older; ${activeCount} of them active` : "No interest logged in Attio"
  );
  add("Structure", POINTS.structure, structure?.points ?? 0, structure?.label ?? "Not stated");
  // The upfront fee already counts in the price, so it weighs less here.
  add("Fees", POINTS.fees, fees ? POINTS.fees - fees.upfront * 0.4 - fees.management * 1.5 - fees.carry * 0.2 : 0, fees?.label ?? "Not stated");

  const facts: [boolean, string][] = [
    [block.pps !== null || block.valuationUsd !== null, "Price per share (or valuation)"],
    [block.sizeUsd !== null, "Size of the block"],
    [structure !== null, "Structure (direct, L1 or L2)"],
    [fees !== null, "Fees (upfront, management and carry)"],
    [block.contacts.length > 0 && !fromTeam, fromTeam ? "Who the real seller or broker is (this was posted by our own team)" : "Who the contact is"],
  ];
  const missing = facts.filter(([known]) => !known).map(([, ask]) => ask);
  const known = facts.length - missing.length;
  add("Complete", POINTS.complete, known * 3, `${known} of 5 key facts known`);
  add("Fresh", POINTS.fresh, days <= 7 ? 10 : days <= 14 ? 8 : days <= 21 ? 6 : 4, days === 0 ? "Updated today" : `Last update ${days} ${days === 1 ? "day" : "days"} ago`);
  const score = scores.reduce((sum, s) => sum + s.got, 0);

  const closed: string[] = [];
  if (block.status && block.status !== "Available") closed.push(block.status);
  else if (/\bWITHDRAWN\b/.test(`${block.overview ?? ""}\n${block.terms ?? ""}`)) closed.push("The notes say it was withdrawn");
  const pass: string[] = [];
  if (listed) pass.push("The company is now public, so buyers can buy its shares on the stock exchange");
  if (call === "expensive") pass.push(`Too expensive: ${words}${feeWords}`);
  if (!buyers.length) pass.push("No buyer interest logged in Attio");

  let group: DeskGroup;
  if (closed.length) group = "closed";
  else if (pass.length) group = "pass";
  // Without the fees or the structure, a low price proves little: a 10% fee can eat the whole discount.
  else if (known < 4 || !fees || !structure || call === "none" || call === "check" || block.classification === "Unconfirmed") group = "info";
  else group = score >= PRIORITY_SCORE ? "priority" : "consider";

  return { group, score, scores, missing, checks, reasons: closed.length ? closed : pass, costPps, vsMarket, marketRange: unclear, call, structure: structure?.label ?? null, fees: fees?.label ?? null };
}
