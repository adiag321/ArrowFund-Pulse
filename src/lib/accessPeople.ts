// People from the company pages (SPV Related Persons + Institutional Decision-Makers) for the
// Investors globe: one entry per person, with every company they are named on. Server only.

import locations from "../../data/people-locations.json";
import { getAllCompanies } from "@/lib/companies";
import { getAllCompanyDetails } from "@/lib/companyDetails";
import { cleanSpvName, getLinkedinUrl, getSpvLinkedinUrl, isSpvEntity, linkedinSearchUrl, spvLinkedinSearchUrl } from "@/lib/linkedinProfiles";
import type { SpvRelatedPerson } from "@/types/companyDetail";
import type { AccessPerson, InvestorPlace } from "@/types/investor";

const byLinkedin: Record<string, string> = locations.linkedin;
const byFiling: Record<string, string> = locations.filings;
const byFirm: Record<string, string> = locations.firms;
const PLACES: Record<string, Omit<InvestorPlace, "id">> = locations.places;
const SAME_CITY_DEGREES = 0.5;

const SUFFIX = /,?\s*\b(Jr|Sr|II|III|IV|Esq|LL\.?M|CFA)\b\.?/gi;

/** First + last name in either order, so "Eric L. Munson" and "Munson Eric" are one person. */
function nameKey(name: string): string {
  const plain = name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(SUFFIX, "").toLowerCase();
  const parts = plain.split(/[\s,.]+/).filter((p) => p.length > 1 && !p.startsWith("("));
  return [parts[0], parts[parts.length - 1]].sort().join(" ");
}

const properCase = (name: string) => (name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s.'-])\p{L}/gu, (c) => c.toUpperCase()).replace(/\bI{2,3}\b/i, (c) => c.toUpperCase()) : name);

const filedPlace = (p: SpvRelatedPerson): string | undefined => byFiling[`${(p.city ?? "").trim().toUpperCase()}|${(p.state ?? "").trim().toUpperCase()}`];
const mostCommon = (counts: Map<string, number>): string | undefined => [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
const tally = (counts: Map<string, number>, key: string, n = 1) => counts.set(key, (counts.get(key) ?? 0) + n);

/** Where an SPV is run from: its manager's filing address, else that of anyone else on the filing. Brokers count least. */
function spvPlace(rows: SpvRelatedPerson[]): string | undefined {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const place = filedPlace(r);
    if (place) tally(counts, place, /\(CRD/i.test(r.personOrEntity) ? 0.01 : isSpvEntity(r.personOrEntity) ? 100 : 1);
  }
  return mostCommon(counts);
}

type Draft = AccessPerson & { filings: Map<string, number>; spvs: Map<string, number>; firm: string | null };

export async function getAccessPeople(attioPlaces: InvestorPlace[]): Promise<{ access: AccessPerson[]; places: InvestorPlace[] }> {
  const [companies, details] = await Promise.all([getAllCompanies(), getAllCompanyDetails()]);
  const companyName = new Map(companies.map((c) => [c.id, c.name]));
  const drafts = new Map<string, Draft>();
  const keyByUrl = new Map<string, string>();

  const add = (rawName: string, companyId: string, group: "SPV" | "Institution", via: string, role: string, linkedin: string | undefined, search: string): Draft => {
    const key = (linkedin && keyByUrl.get(linkedin)) || nameKey(rawName); // one profile = one person, however the name is spelled
    if (linkedin) keyByUrl.set(linkedin, key);
    const d: Draft = drafts.get(key) ?? {
      id: `access:${key}`, name: properCase(rawName), groups: [], companies: [], place: null, placeSource: null,
      linkedin: null, linkedinSearch: search, filings: new Map(), spvs: new Map(), firm: null,
    };
    drafts.set(key, d);
    d.linkedin ??= linkedin ?? null;
    if (!d.groups.includes(group)) d.groups.push(group);
    if (!d.companies.some((c) => c.id === companyId && c.via === via)) d.companies.push({ id: companyId, name: companyName.get(companyId) ?? companyId, via, role });
    return d;
  };

  for (const [id, detail] of Object.entries(details)) {
    for (const h of detail.institutionalHolderPeople ?? []) {
      if (isSpvEntity(h.name)) continue;
      const d = add(h.name, id, "Institution", h.firm, h.role, getLinkedinUrl(h.name, h.firm), linkedinSearchUrl(h.name, h.firm));
      if (byFirm[h.firm]) d.firm ??= h.firm;
    }
    const rowsBySpv = new Map<string, SpvRelatedPerson[]>();
    for (const p of detail.spvRelatedPersons ?? []) rowsBySpv.set(p.spvName, [...(rowsBySpv.get(p.spvName) ?? []), p]);
    for (const p of detail.spvRelatedPersons ?? []) {
      const name = cleanSpvName(p.personOrEntity);
      if (!name || /^n\/?a$/i.test(name) || isSpvEntity(p.personOrEntity)) continue;
      const d = add(name, id, "SPV", p.spvName, p.relationship, getSpvLinkedinUrl(p.personOrEntity), spvLinkedinSearchUrl(p.personOrEntity));
      const filed = filedPlace(p);
      if (filed) tally(d.filings, filed);
      const spv = spvPlace(rowsBySpv.get(p.spvName) ?? []);
      if (spv) tally(d.spvs, spv);
    }
  }

  // A city both lists know gets one id, so its two dots sit together on the globe.
  const places = new Map(attioPlaces.map((p) => [p.id, p]));
  const placeId = (key: string): string => {
    const p = PLACES[key];
    const same = attioPlaces.find(
      (a) => a.city.toLowerCase() === p.city.toLowerCase() && Math.abs(a.lat - p.lat) < SAME_CITY_DEGREES && Math.abs(a.lng - p.lng) < SAME_CITY_DEGREES
    );
    if (same) return same.id;
    places.set(key, { id: key, ...p });
    return key;
  };

  const access = [...drafts.values()].map(({ filings, spvs, firm, ...person }): AccessPerson => {
    const filed = mostCommon(filings);
    const spv = mostCommon(spvs);
    const onProfile = person.linkedin ? byLinkedin[person.linkedin] : undefined;
    const key = onProfile ?? filed ?? (firm ? byFirm[firm] : undefined) ?? spv;
    if (!key) return person;
    return { ...person, place: placeId(key), placeSource: onProfile ? "linkedin" : filed ? "filing" : firm ? "firm" : "spv" };
  });
  access.sort((a, b) => a.name.localeCompare(b.name));
  return { access, places: [...places.values()] };
}
