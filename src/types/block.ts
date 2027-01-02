// A supply block from Attio, as returned by /api/blocks/[companyId].
export type BlockContact = { role: string; name: string };

export type Block = {
  id: string;
  name: string;
  date: string; // ISO timestamp the block was logged in Attio
  status: string | null; // Available | Reserved | Sold | Withdrawn
  classification: string | null;
  contacts: BlockContact[];
  firm: string | null;
  sellerFund: string | null;
  sizeUsd: number | null;
  // Read out of the free-text Terms / Block Name (Attio has no price field). null = not stated.
  pps: number | null;
  ppsBasis: string | null; // set when pps is worked out (from a valuation, a share count or a round) rather than stated: how
  splitNote?: string; // set in the browser when pps was divided by a later stock split
  valuationUsd: number | null;
  toRound?: number | null; // what the notes say against a round: -0.1 = "10% discount to primary", 0 = at the round's price
  primaryUsd?: number | null; // what the notes say the round itself is worth
  priceNeedsCheck: boolean; // more than one price was found; `pps` is the first
  terms: string | null;
  overview: string | null;
  statusUpdate: string | null;
  source: string | null;
  externalOwner: string | null;
  attioUrl: string | null;
};
