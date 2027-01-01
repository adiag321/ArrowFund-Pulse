export type DeskGroup = "priority" | "consider" | "info" | "pass" | "closed";

export type DeskBuyer = { name: string; status: string | null; active: boolean; recent: boolean; lastAt: string; sizeUsd: number | null; terms: string | null; url: string | null };

/** `got` out of `max` points, with the reason in plain words. */
export type DeskScore = { label: string; got: number; max: number; why: string };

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

export type DealDeskData = {
  configured: boolean;
  blocks: DeskBlock[]; // best score first
  buyers: Record<string, DeskBuyer[]>; // by companyKey, recent ones first
};
