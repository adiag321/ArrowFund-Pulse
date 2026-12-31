export type Investor = {
  id: string;
  name: string;
  firm: string | null;
  jobTitle: string | null;
  types: string[]; // "LP", "Family office"...
  checkSize: string | null;
  lastContacted: string | null; // ISO
  interests: string[]; // "OpenAI ($5M)"
  place: string | null; // id of the InvestorPlace; null when Attio has no city for them or their firm
  viaFirm: boolean; // the city is the firm's, not the person's own
  country: string | null; // country code, for people with no city
  linkedin: string | null;
  attioUrl: string | null;
};
export type InvestorPlace = { id: string; city: string; country: string | null; lat: number; lng: number };
export type InvestorData = { configured: boolean; investors: Investor[]; places: InvestorPlace[] };
