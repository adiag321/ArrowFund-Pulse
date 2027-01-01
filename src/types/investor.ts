/** The button for everyone on the team's priority lists in Attio; it comes first. */
export const PRIORITY_LABEL = "Priority list";

export type Investor = {
  id: string;
  name: string;
  firm: string | null;
  jobTitle: string | null;
  types: string[]; // "LP", "Family office"...
  checkSize: string | null;
  lastContacted: string | null; // ISO
  added: string; // ISO, when they were added to Attio
  interests: string[]; // "OpenAI ($5M)"
  place: string | null; // id of the InvestorPlace; null when no city is known for them or their firm
  country: string | null; // country code, for people with no city
  region: string | null; // state or region, for people with no city
  placeSource: "own" | "firm" | "notes" | "phone" | "email" | null; // where the city or country comes from
  linkedin: string | null;
  attioUrl: string | null;
};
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
