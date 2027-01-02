export type DeskGroup = "priority" | "consider" | "info" | "pass" | "closed";

export type DeskBuyer = { name: string; status: string | null; active: boolean; recent: boolean; lastAt: string; sizeUsd: number | null; terms: string | null; url: string | null };

/** `got` out of `max` points, with the reason in plain words. */
export type DeskScore = { label: string; got: number; max: number; why: string };

/** What a share trades for, from every source we have. */
export type MarketPrice = {
  price: number;
  sources: { name: string; price: number; date: string; url: string | null; used: boolean }[]; // not used = too far from the others
  unsure: boolean; // the sources don't agree
};

/** What the price is worth, by simple rules (blockScore.ts). close = within 15%; check = the prices we have disagree or can't be relied on. */
export type PriceCall = "good" | "close" | "check" | "expensive" | "none";

/** Every price this block was held against, and what that says. */
export type PriceCheck = { verdict: string; refs: { name: string; what: string; diff: number | null; url: string | null; date: string | null }[] };
/** Among the sellers of the same company. rank 1 = cheapest; best = the one to go for. */
export type Offer = { rank: number; of: number; overCheapest: number; best: boolean };

export type DeskBlock = {
  id: string;
  name: string;
  companyKey: string;
  companyName: string;
  companyId: string | null; // null = no page on this site
  group: DeskGroup;
  score: number; // 0 to 100
  scores: DeskScore[];
  reasons: string[]; // why it is in Pass or Closed
  missing: string[]; // what to ask the seller
  checks: string[]; // things that look off and need a person
  pps: number | null;
  ppsBasis: string | null;
  costPps: number | null; // pps plus the upfront fee
  marketPps: number | null;
  vsMarket: number | null; // costPps against marketPps: -0.1 = 10% cheaper
  vsRound: number | null; // the same against the newest round, or the discount to it that the notes state
  roundCounts: boolean; // that round is recent enough to judge the price by
  marketRange: { low: number; high: number } | null; // the sites are too far apart: no percentage, show what they say
  call: PriceCall;
  priceCheck: PriceCheck | null;
  offer: Offer | null; // null when it is the only seller with a price
  structure: string | null;
  fees: string | null;
  sizeUsd: number | null;
  valuationUsd: number | null;
  contacts: string[];
  alsoListed: string[]; // other Attio records of this same block
  addedAt: string;
  activeAt: string; // newest dated note, else addedAt
  terms: string | null;
  attioUrl: string | null;
};

export type DeskRound = { label: string; date: string | null; valuationUsd: number | null; pps: number | null; estimated: boolean; reported: boolean; url: string | null }; // reported: in the press, not closed; estimated: valuation ÷ share count

/** Blocks still open to us (not closed) and the buyers logged for a company. */
export type DeskCount = { blocks: number; buyers: number };
export type DeskCounts = Record<string, DeskCount>; // by companyKey, only companies with at least one of them

export type DealDeskData = {
  configured: boolean;
  blocks: DeskBlock[]; // best score first
  market: Record<string, MarketPrice>; // by companyKey
  rounds: Record<string, DeskRound>; // the newest round with a price, by companyKey
  sectors: Record<string, string>; // by companyKey
  buyers: Record<string, DeskBuyer[]>; // by companyKey, recent ones first
  counts: DeskCounts; // also companies with buyers but no block
};
