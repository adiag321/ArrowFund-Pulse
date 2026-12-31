export type SignalType = "tender" | "spv" | "funding" | "ipo" | "desk" | "hiring" | "leadership" | "sale" | "bankruptcy" | "ma" | "deal" | "trouble" | "product" | "other";
export type SignalSource = "news" | "company" | "sec" | "attio" | "jobs" | "gov" | "court" | "social";

export type SignalStage = "early" | "growth" | "late";

export type Signal = {
  id: string;
  type: SignalType;
  companyId: string | null; // null for a company that is not in the Companies tab
  companyName: string; // "" when the headline doesn't make it clear
  stage: SignalStage | null; // null when not stated
  bulk?: boolean; // one of a long list of filings, folded per day on the page
  title: string; // the source's own headline; our wording for filings, jobs, contracts and Attio
  url: string; // a path on this site for Attio signals
  sourceName: string;
  source: SignalSource;
  publishedAt: string; // ISO
  others: { sourceName: string; url: string }[]; // the same story elsewhere
};
/** What Arrow already has on a company, from Attio */
export type SignalTeam = { interests: number; openBlocks: number };
export type SignalData = { signals: Signal[]; team: Record<string, SignalTeam>; checkedAt: string };
