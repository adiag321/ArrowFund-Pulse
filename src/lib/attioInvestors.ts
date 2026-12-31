// Investors for the globe, read live from Attio people (server only). INTERNAL DATA: names, check
// sizes, interests. The app has no sign-in, so anyone who can open the deployment can read them.
// Set INVESTORS_ENABLED=0 to switch the tab and API off.

import { isAttioConfigured, listMembers, queryAll, refs, text, type AttioRecord } from "@/lib/attio";
import { CITY_ALIASES, CITY_COORDS, CITY_STATES } from "@/lib/cityCoords";
import { untypedInvestorType } from "@/lib/investorRelevance";
import type { Investor, InvestorPlace } from "@/types/investor";

const CACHE_MS = 10 * 60 * 1000;

// Attio's "LP / FO / RIA" options that are investors or brokers, and what the page calls them. The others
// (service providers, founders, supply) are left out.
const TYPES: Record<string, string> = {
  LP: "LP",
  "Family Office": "Family office",
  Institutional: "Institutional",
  "GP tier 1": "GP",
  "GP tier 2": "GP",
  VC: "VC",
  RIA: "RIA",
  "Angel Investors": "Angel",
  "Dedicated Fund": "Dedicated fund",
  "Discretionary priority": "Discretionary",
  "Intermediary - Unlicensed": "Broker",
  "Intermediary - Licensed Institutional": "Broker",
  "Intermediary - Licensed Boutique": "Broker",
};
// Attio still lists the marketplace Hiive under the name it later took.
const FIRM_NAMES: Record<string, string> = { Clarity: "Hiive" };
// Everyone on this Attio list is shown, whatever their type, and gets a button of its own.
const ASIAN_LIST = { slug: "asian_investor_list", label: "Asian investor list" };
const EXCLUDED_TAGS = new Set(["Blacklist", "Unethical", "Sociopath"]);

export const isInvestorsEnabled = () => isAttioConfigured() && process.env.INVESTORS_ENABLED !== "0";

const options = (r: AttioRecord, slug: string) => (r.values[slug] ?? []).flatMap((v) => v.option?.title ?? []);
const compactUsd = (n: number) => `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n)}`;

type Located = { city: string; region: string | null; country: string | null; lat: number | null; lng: number | null };
function cityOf(r: AttioRecord | undefined): Located | null {
  const l = r?.values.primary_location?.[0];
  if (!l) return null;
  const country = l.country_code ?? null;
  const raw = l.locality?.trim() || (country ? CITY_STATES[country] : undefined);
  if (!raw) return null;
  const lat = l.latitude ? Number(l.latitude) : null;
  const lng = l.longitude ? Number(l.longitude) : null;
  return { city: CITY_ALIASES[raw.toLowerCase()] ?? raw, region: l.region ?? null, country, lat, lng };
}

async function load(): Promise<{ investors: Investor[]; places: InvestorPlace[] }> {
  const [everyone, companyRecords, interestRecords, asianList] = await Promise.all([
    queryAll("people"),
    queryAll("companies"),
    queryAll("interests"),
    listMembers(ASIAN_LIST.slug),
  ]);
  const companies = new Map(companyRecords.map((c) => [c.id.record_id, c]));
  const firmOf = (p: AttioRecord) => companies.get(refs(p, "company")[0] ?? "");
  const nameOf = (p: AttioRecord) => (p.values.name?.[0]?.full_name ?? "").replace(/^['"\s]+|['"\s]+$|\s*\+\s*\d+$/g, "").replace(/\s+/g, " ");
  const contactIds = new Set(interestRecords.flatMap((i) => refs(i, "associated_contacts")));

  const people = new Map<string, AttioRecord>();
  const inferredTypes = new Map<string, string>();
  for (const p of everyone) {
    const id = p.id.record_id;
    const attioTypes = options(p, "lp_fo_ria");
    if (attioTypes.some((t) => TYPES[t]) || options(p, "tags").includes("FO")) people.set(id, p);
    // Someone with a recorded interest but no type at all is a buyer.
    else if (attioTypes.length === 0 && contactIds.has(id)) people.set(id, p);
    else if (asianList.has(id)) people.set(id, p);
  }
  const names = new Set([...people.values()].map((p) => nameOf(p).toLowerCase()));
  for (const p of everyone) {
    const [id, name] = [p.id.record_id, nameOf(p)];
    if (!name || options(p, "lp_fo_ria").length > 0) continue;
    const type = untypedInvestorType(p, name, firmOf(p));
    if (!type) continue;
    if (!people.has(id) && names.has(name.toLowerCase())) continue; // a second record of someone already in
    names.add(name.toLowerCase());
    people.set(id, p);
    inferredTypes.set(id, type);
  }
  const companyName = (id: string | undefined) => (id && companies.has(id) ? text(companies.get(id)!, "name") : null);

  const interestsByPerson = new Map<string, Set<string>>();
  for (const i of interestRecords) {
    const asset = companyName(refs(i, "asset")[0]);
    if (!asset || i.values.status?.[0]?.status?.title === "Closed Passed") continue;
    const size = Number(i.values.allocation_size?.[0]?.currency_value ?? 0);
    for (const id of refs(i, "associated_contacts")) {
      const set = interestsByPerson.get(id) ?? new Set();
      interestsByPerson.set(id, set.add(size > 0 ? `${asset} (${compactUsd(size)})` : asset));
    }
  }

  // Coordinates Attio gives for one record place everyone else in the same city.
  const known = new Map<string, [number, number]>();
  const placeKey = (l: Located) => {
    const listed = CITY_COORDS[l.city.toLowerCase()];
    const country = listed?.[2] ?? l.country;
    // State only in the US, where one name means several cities (Springfield, Arlington...).
    return [l.city.toLowerCase(), !listed && country === "US" ? (l.region ?? "").toLowerCase() : "", country ?? ""].join("|");
  };
  for (const r of [...people.values(), ...companies.values()]) {
    const l = cityOf(r);
    if (l?.lat && l.lng) known.set(placeKey(l), known.get(placeKey(l)) ?? [l.lat, l.lng]);
  }

  // A city listed without its state (or country) takes the only known city of that name, if there is one.
  const byCity = new Map<string, string[]>();
  for (const key of known.keys()) byCity.set(key.split("|")[0], [...(byCity.get(key.split("|")[0]) ?? []), key]);

  const places = new Map<string, InvestorPlace>();
  const locate = (l: Located | null): string | null => {
    if (!l) return null;
    let key = placeKey(l);
    const sameName = byCity.get(l.city.toLowerCase()) ?? [];
    if (!known.has(key) && (!l.region || !l.country) && sameName.length === 1) key = sameName[0];
    const listed = CITY_COORDS[l.city.toLowerCase()];
    const coords = listed ?? known.get(key);
    if (!coords) return null;
    if (!places.has(key)) places.set(key, { id: key, city: l.city, country: listed?.[2] ?? (key.split("|")[2] || null), lat: coords[0], lng: coords[1] });
    return key;
  };

  const investors: Investor[] = [];
  for (const [id, p] of people) {
    if (options(p, "tags").some((t) => EXCLUDED_TAGS.has(t))) continue;
    const name = nameOf(p);
    if (!name) continue;
    const firmRecord = firmOf(p);
    const firmName = (firmRecord && text(firmRecord, "name")) || "";
    const own = locate(cityOf(p));
    const place = own ?? locate(cityOf(firmRecord));
    const types = new Set(options(p, "lp_fo_ria").flatMap((t) => TYPES[t] ?? []));
    if (options(p, "tags").includes("FO")) types.add("Family office");
    const inferred = inferredTypes.get(id);
    if (types.size === 0 && inferred) types.add(inferred);
    if (asianList.has(id)) types.add(ASIAN_LIST.label);
    if (types.size === 0) types.add("Other buyer");
    const contacted = p.values.last_contacted?.[0]?.value ?? p.values.last_interaction?.[0]?.interacted_at;
    investors.push({
      id,
      name,
      firm: FIRM_NAMES[firmName] ?? (firmName || null),
      jobTitle: text(p, "job_title")?.replace(/\s*\(now Clarity\)/i, "") ?? null,
      types: [...types],
      checkSize: options(p, "check_size_range").join(", ") || null,
      lastContacted: typeof contacted === "string" ? contacted : null,
      interests: [...(interestsByPerson.get(id) ?? [])],
      place,
      viaFirm: !own && place !== null,
      country: p.values.primary_location?.[0]?.country_code ?? null,
      linkedin: text(p, "linkedin"),
      attioUrl: p.web_url ?? null,
    });
  }
  investors.sort((a, b) => a.name.localeCompare(b.name));
  return { investors, places: [...places.values()] };
}

let cache: { at: number; data: ReturnType<typeof load> } | null = null;

export async function getInvestors() {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const entry = { at: Date.now(), data: load() };
    cache = entry;
    entry.data.catch(() => {
      if (cache === entry) cache = null;
    });
  }
  return cache.data;
}
