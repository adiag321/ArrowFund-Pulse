import linkedinData from "../../data/linkedin-profiles.json";

const profiles: Record<string, string> = linkedinData.profiles;
const spvPeople: Record<string, string> = linkedinData.spvPeople;
const spvEntities: Record<string, string> = linkedinData.spvEntities;

/** Verified LinkedIn profile URL for a decision-maker, or undefined if none has been confirmed. */
export function getLinkedinUrl(name: string, firm: string): string | undefined {
  return profiles[`${name}|${firm}`];
}

/** LinkedIn people-search URL, used when no verified profile exists. */
export function linkedinSearchUrl(name: string, firm: string): string {
  const firmHint = firm.replace(/\s*\(.*?\)\s*/g, " ").replace(/,?\s*(LLC|Inc\.?|Company)\b/gi, "").trim();
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${name} ${firmHint}`)}`;
}

// Form D "Person / Entity" values mix individuals with LLCs/LPs/brokers. Anything carrying a
// legal-entity or fund-industry word is treated as an entity (company page, never a Notion contact).
const ENTITY_PATTERN =
  /\b(LLC|L\.L\.C\.?|LP|L\.P\.?|Inc\.?|Ltd\.?|Limited|Corp\.?|Corporation|Trust|Partners|Fund|Funds|Holdings|Capital|Management|Securities|Advisors|Advisers|Company|GP|Bank|Ventures|Group|Markets|CRD|Investments|Associates|AG|SA|PLC|LLP|Series|SPV|Foundation|Trustee|Platform|Global|Equity)\b/i;

export function isSpvEntity(personOrEntity: string): boolean {
  return ENTITY_PATTERN.test(personOrEntity);
}

/** Strips Form D filing noise ("/s/ ", "N/A ", "- ", "(CRD 123)", trailing " -") for display/search. */
export function cleanSpvName(raw: string): string {
  return raw
    .replace(/^(?:\s*(?:\/s\/|n\/a|na|\(none\)|-+)\s+)+/i, "")
    .replace(/\s*\(CRD[^)]*\)/i, "")
    .replace(/\s+-\s*$/, "")
    .trim();
}

/**
 * Verified LinkedIn URL for an SPV Related Person row, keyed by `personOrEntity` exactly as
 * filed: a personal /in/ profile for people, a /company/ page for entities. Undefined if none
 * has been confirmed.
 */
export function getSpvLinkedinUrl(personOrEntity: string): string | undefined {
  return spvPeople[personOrEntity] ?? spvEntities[personOrEntity];
}

/** LinkedIn search URL (people or companies) for an SPV row with no verified profile. */
export function spvLinkedinSearchUrl(personOrEntity: string): string {
  const type = isSpvEntity(personOrEntity) ? "companies" : "people";
  return `https://www.linkedin.com/search/results/${type}/?keywords=${encodeURIComponent(cleanSpvName(personOrEntity))}`;
}
