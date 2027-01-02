/** The button for everyone on the team's priority lists in Attio; it comes first. */
export const PRIORITY_LABEL = "Priority list";

/** A company someone wants to buy, or has a buyer for. */
export type Want = {
  key: string; // our company id, or "attio:" + name when it has no page here; the same as in the Deal Desk
  name: string;
  sizeUsd: number | null;
  forBuyer: boolean; // they bring the buyer (brokers, introducers) rather than buy themselves
  at: string; // ISO, newest record
};

export type Investor = {
  id: string;
  name: string;
  firm: string | null;
  jobTitle: string | null;
  types: string[]; // "LP", "Family office"...
  checkSize: string | null;
  lastContacted: string | null; // ISO
  added: string; // ISO, when they were added to Attio
  wants: Want[]; // newest first
  sectors: string[]; // "Fintech", "Defense"...
  place: string | null; // id of the InvestorPlace; null when no city is known for them or their firm
  country: string | null; // country code, for people with no city
  region: string | null; // state or region, for people with no city
  placeSource: "own" | "firm" | "notes" | "phone" | "email" | null; // where the city or country comes from
  linkedin: string | null;
  attioUrl: string | null;
};
/** Someone in Our Network: investors and brokers, and also founders, advisers, insiders and friends. */
export type NetworkPerson = Pick<Investor, "id" | "name" | "firm" | "jobTitle" | "types" | "lastContacted" | "linkedin" | "attioUrl"> & {
  wants: Want[];
  emails: string[];
  phones: string[];
  where: string | null; // city, or the country when no city is known
  area: Area | null;
};
export type Area = "Asia" | "Middle East" | "Europe" | "Americas" | "Elsewhere";
export type NetworkData = { configured: boolean; people: NetworkPerson[] };
export type InvestorPlace = { id: string; city: string; country: string | null; lat: number; lng: number };
export type InvestorData = { configured: boolean; investors: Investor[]; access: AccessPerson[]; places: InvestorPlace[] };

// Someone named on a company page: SPV Related Persons and Institutional Decision-Makers.
export type AccessPerson = {
  id: string;
  name: string;
  groups: ("SPV" | "Institution")[];
  companies: { id: string; name: string; via: string; role: string }[]; // via = the SPV or the fund manager
  place: string | null; // id of the InvestorPlace
  placeSource: "linkedin" | "filing" | "firm" | "spv" | null;
  linkedin: string | null; // verified profile only
  linkedinSearch: string;
};
