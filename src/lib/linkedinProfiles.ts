import linkedinData from "../../data/linkedin-profiles.json";

const profiles: Record<string, string> = linkedinData.profiles;

/** Verified LinkedIn profile URL for a decision-maker, or undefined if none has been confirmed. */
export function getLinkedinUrl(name: string, firm: string): string | undefined {
  return profiles[`${name}|${firm}`];
}

/** LinkedIn people-search URL, used when no verified profile exists. */
export function linkedinSearchUrl(name: string, firm: string): string {
  const firmHint = firm.replace(/\s*\(.*?\)\s*/g, " ").replace(/,?\s*(LLC|Inc\.?|Company)\b/gi, "").trim();
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${name} ${firmHint}`)}`;
}
