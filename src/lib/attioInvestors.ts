// Investors for the globe, read live from Attio people (server only). INTERNAL DATA: names, check
// sizes, interests. The app has no sign-in, so anyone who can open the deployment can read them.
// Set INVESTORS_ENABLED=0 to switch the tab and API off.

import { unstable_cache } from "next/cache";
import { isAttioConfigured, listMembers, queryAll, refs, text, type AttioRecord } from "@/lib/attio";
import { OFF_SITE, siteIdFor } from "@/lib/attioBlocks";
import { companies as siteCompanies } from "@/lib/companies";
import { CITY_ALIASES, CITY_COORDS, CITY_STATES, NOTE_CITIES, PLACE_COORDS, STATE_NAMES } from "@/lib/cityCoords";
import { isMailbox, isUnsortedAddition, untypedInvestorType, wasContacted } from "@/lib/investorRelevance";
import { networkType } from "@/lib/networkRelevance";
import { PRIORITY_LABEL, type Investor, type InvestorPlace, type Want } from "@/types/investor";
import lookedUp from "../../data/network-types.json";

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
// The same for the team's own priority lists, as one button.
const PRIORITY_LISTS = {
  // A list's slug or its id
  slugs: ["priority_distributions_gps_lps_fos_rias_vcs_angel_investors", "12303879-eec6-4d72-b6b8-804289eb6437", "tier_one_lp_list", "discretionary_fund_distribution_list"],
  label: PRIORITY_LABEL,
};
// Added by hand lately and contacted, with only a name on file: shown, so new contacts are never missed.
const UNSORTED = "Type not set";
const RECENT_MS = 90 * 86_400_000;
const BUYS = ["LP", "Family office", "Institutional", "GP", "VC", "RIA", "Angel"]; // may buy for themselves, even when also a broker
const EXCLUDED_TAGS = new Set(["Blacklist", "Unethical", "Sociopath"]);

export const isInvestorsEnabled = () => isAttioConfigured() && process.env.INVESTORS_ENABLED !== "0";

const options = (r: AttioRecord, slug: string) => (r.values[slug] ?? []).flatMap((v) => v.option?.title ?? []);
const siteNames = new Map(siteCompanies.map((c) => [c.id, c.name]));

type Located = { city: string; region: string | null; country: string | null; lat: number | null; lng: number | null };
function cityOf(r: AttioRecord | undefined): Located | null {
  const l = r?.values.primary_location?.[0];
  if (!l) return null;
  const country = l.country_code ?? null;
  const raw = l.locality?.trim() || CITY_ALIASES[l.region?.trim().toLowerCase() ?? ""] || (country ? CITY_STATES[country] : undefined);
  if (!raw) return null;
  const lat = l.latitude ? Number(l.latitude) : null;
  const lng = l.longitude ? Number(l.longitude) : null;
  return { city: CITY_ALIASES[raw.toLowerCase()] ?? raw, region: STATE_NAMES[l.region ?? ""] ?? l.region ?? null, country, lat, lng };
}

// "a Dallas investment firm", "based in Monaco", "Singapore-based"; not a meeting, trip or event there.
const NOTE_CITY = new RegExp(
  `(?<!\\b(?:met|meet|meeting|event|events)\\b[^.]{0,30})(?:(?:\\b(?:an?|the|in)\\s|\\()(${Object.keys(NOTE_CITIES).join("|")})\\b(?! (?:meeting|trip|event|private capital))|\\b(${Object.keys(NOTE_CITIES).join("|")})-based)`
);
function cityInNotes(p: AttioRecord): Located | null {
  const m = NOTE_CITY.exec(text(p, "arrow_context") ?? "");
  const city = m?.[1] ?? m?.[2];
  return city ? { city, region: NOTE_CITIES[city][0], country: NOTE_CITIES[city][1], lat: null, lng: null } : null;
}

// Offices everywhere: a colleague's city says nothing about the others.
const MANY_OFFICES = /morgan|goldman|ubs|citi|barclays|merrill|wells fargo|mckinsey|raymond james|jefferies|deutsche|hsbc|blackrock/i;
const EMAIL_COUNTRIES: Record<string, string> = { sg: "SG", hk: "HK", cn: "CN", jp: "JP", uk: "GB", fr: "FR", de: "DE", ch: "CH", it: "IT" };
const emailCountry = (p: AttioRecord) =>
  (p.values.email_addresses ?? []).map((v) => EMAIL_COUNTRIES[v.email_domain?.split(".").pop() ?? ""]).find(Boolean) ?? null;

export const ASIAN_LABEL = ASIAN_LIST.label;
/** Bucket by Attio record id, for people whose LinkedIn headline was looked up because Attio has no title for them. */
const LOOKED_UP = lookedUp as Record<string, string>;
type Contact = { emails: string[]; phones: string[] };

/** Investors only, or with `wide` also founders, advisers, insiders and friends (Our Network, networkRelevance.ts), with their email addresses and phone numbers in `contacts`. */
export async function loadPeople(wide: boolean): Promise<{ investors: Investor[]; places: InvestorPlace[]; contacts: Map<string, Contact> }> {
  const [everyone, companyRecords, interestRecords, asianList, ...priorityLists] = await Promise.all([
    queryAll("people", undefined, 12),
    queryAll("companies", undefined, 7),
    queryAll("interests"),
    listMembers(ASIAN_LIST.slug),
    ...PRIORITY_LISTS.slugs.map(listMembers),
  ]);
  const companies = new Map(companyRecords.map((c) => [c.id.record_id, c]));
  const firmOf = (p: AttioRecord) => companies.get(refs(p, "company")[0] ?? "");
  const nameOf = (p: AttioRecord) => (p.values.name?.[0]?.full_name ?? "").replace(/^['"\s]+|['"\s]+$|\s*\+\s*\d+$/g, "").replace(/\s+/g, " ");
  const contactIds = new Set(interestRecords.flatMap((i) => refs(i, "associated_contacts")));

  const priority = new Set(priorityLists.flatMap((list) => [...list]));

  const people = new Map<string, AttioRecord>();
  const inferredTypes = new Map<string, string>();
  for (const p of everyone) {
    const id = p.id.record_id;
    const attioTypes = options(p, "lp_fo_ria");
    if (attioTypes.some((t) => TYPES[t]) || options(p, "tags").includes("FO")) people.set(id, p);
    // Someone with a recorded interest but no type at all is a buyer.
    else if (attioTypes.length === 0 && contactIds.has(id)) people.set(id, p);
    else if (asianList.has(id) || priority.has(id)) people.set(id, p);
  }
  const names = new Set([...people.values()].map((p) => nameOf(p).toLowerCase()));
  for (const p of everyone) {
    const [id, name] = [p.id.record_id, nameOf(p)];
    if (!name || options(p, "lp_fo_ria").length > 0 || !wasContacted(p)) continue;
    const recent = Date.now() - Date.parse(p.created_at) < RECENT_MS;
    const type = untypedInvestorType(p, name, firmOf(p)) ?? (recent && isUnsortedAddition(p, name) ? UNSORTED : null);
    if (!type) continue;
    if (!people.has(id) && names.has(name.toLowerCase())) continue; // a second record of someone already in
    names.add(name.toLowerCase());
    people.set(id, p);
    inferredTypes.set(id, type);
  }
  if (wide)
    for (const p of everyone) {
      const id = p.id.record_id;
      const mails = p.values.email_addresses ?? [];
      if (people.has(id) || mails.some((m) => /^arrowfund\./.test(m.email_domain ?? "")) || isMailbox(nameOf(p) || mails[0]?.email_address || "")) continue;
      const type = (options(p, "lp_fo_ria").length ? null : untypedInvestorType(p, nameOf(p), firmOf(p))) ?? networkType(p, firmOf(p)) ?? LOOKED_UP[id];
      if (!type) continue;
      people.set(id, p);
      inferredTypes.set(id, type);
    }
  const companyName = (id: string | undefined) => (id && companies.has(id) ? text(companies.get(id)!, "name") : null);

  // What each person wants: interests they are linked to or brought in, and the companies noted on their own record.
  const wantsByPerson = new Map<string, Map<string, Want>>();
  const addWant = (personId: string, assetId: string | undefined, want: Pick<Want, "sizeUsd" | "forBuyer" | "at">) => {
    const asset = companyName(assetId);
    if (!asset) return;
    const key = siteIdFor(asset) ?? `${OFF_SITE}${asset}`;
    const wants = wantsByPerson.get(personId) ?? new Map<string, Want>();
    const old = wants.get(key);
    const newest = !old || want.at > old.at ? want : old;
    wants.set(key, {
      key,
      name: siteNames.get(key) ?? asset,
      sizeUsd: newest.sizeUsd ?? old?.sizeUsd ?? want.sizeUsd,
      forBuyer: want.forBuyer && (old?.forBuyer ?? true),
      at: newest.at,
    });
    wantsByPerson.set(personId, wants);
  };
  for (const i of interestRecords) {
    if (i.values.status?.[0]?.status?.title?.startsWith("Closed")) continue;
    const size = Number(i.values.allocation_size?.[0]?.currency_value ?? 0);
    const title = (text(i, "name") ?? "").toLowerCase();
    const buyers = new Set(refs(i, "associated_contacts"));
    for (const id of new Set([...buyers, ...refs(i, "intermediary")])) {
      const person = people.get(id);
      if (!person) continue;
      // "Jane Doe - Databricks": she is the buyer, also when only filed as the intermediary.
      const own = buyers.has(id) || title.startsWith(nameOf(person).toLowerCase());
      for (const asset of refs(i, "asset")) addWant(id, asset, { sizeUsd: size > 0 ? size : null, forBuyer: !own, at: i.created_at });
    }
  }
  for (const [id, p] of people) {
    for (const v of p.values.companies_of_interest ?? []) addWant(id, v.target_record_id, { sizeUsd: null, forBuyer: false, at: v.active_from ?? p.created_at });
  }

  // Coordinates Attio gives for one record place everyone else in the same city.
  const known = new Map<string, [number, number]>(Object.entries(PLACE_COORDS));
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

  // A firm Attio has no city for takes the one mentioned in the notes of someone who works there.
  const firmNoteCity = new Map<string, Located>();
  for (const p of everyone) {
    const firmId = refs(p, "company")[0];
    if (MANY_OFFICES.test(companyName(firmId) ?? "")) continue;
    const city = firmId && !firmNoteCity.has(firmId) ? cityInNotes(p) : null;
    if (city) firmNoteCity.set(firmId, city);
  }
  /** City if there is one, else the state or country, with where it was found. */
  const whereIs = (p: AttioRecord, firm: AttioRecord | undefined): Pick<Investor, "place" | "country" | "region" | "placeSource"> => {
    const at = (place: string | null, placeSource: Investor["placeSource"]) => ({ place, country: null, region: null, placeSource });
    const own = p.values.primary_location?.[0];
    const ownCity = locate(cityOf(p));
    if (ownCity) return at(ownCity, "own");
    const firmCity = locate(cityOf(firm));
    if (firmCity) return at(firmCity, "firm");
    const fits = (l: Located | null | undefined) => (l && (!own?.country_code || own.country_code === l.country) ? l : null);
    const noted = locate(fits(cityInNotes(p)));
    if (noted) return at(noted, "notes");
    const colleague = locate(fits(firm && firmNoteCity.get(firm.id.record_id)));
    if (colleague) return at(colleague, "firm");

    const firmAt = firm?.values.primary_location?.[0];
    const areas = [
      { country: own?.country_code, region: own?.region, source: "own" },
      { country: p.values.phone_numbers?.[0]?.country_code, region: null, source: "phone" },
      { country: firmAt?.country_code, region: firmAt?.region, source: "firm" },
      { country: emailCountry(p), region: null, source: "email" },
    ] as const;
    const area = areas.find((a) => a.country);
    if (!area?.country) return at(null, null);
    const cityState = CITY_STATES[area.country];
    if (cityState) return at(locate({ city: cityState, region: null, country: area.country, lat: null, lng: null }), area.source);
    return { place: null, country: area.country, region: area.region ? (STATE_NAMES[area.region] ?? area.region) : null, placeSource: area.source };
  };

  const investors: Investor[] = [];
  const contacts = new Map<string, Contact>();
  for (const [id, p] of people) {
    if (options(p, "tags").some((t) => EXCLUDED_TAGS.has(t))) continue;
    const emails = [...new Set((p.values.email_addresses ?? []).flatMap((v) => (v.email_address && !/no-?reply|notification/i.test(v.email_address) ? v.email_address : [])))];
    const name = nameOf(p) || (wide ? emails[0] : "");
    if (!name) continue;
    if (wide) contacts.set(id, { emails, phones: [...new Set((p.values.phone_numbers ?? []).flatMap((v) => v.phone_number ?? []))] });
    const firmRecord = firmOf(p);
    const firmName = (firmRecord && text(firmRecord, "name")) || "";
    const types = new Set(options(p, "lp_fo_ria").flatMap((t) => TYPES[t] ?? []));
    if (options(p, "tags").includes("FO")) types.add("Family office");
    const inferred = inferredTypes.get(id);
    if (types.size === 0 && inferred) types.add(inferred);
    if (asianList.has(id)) types.add(ASIAN_LIST.label);
    if (priority.has(id)) types.add(PRIORITY_LISTS.label);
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
      added: p.created_at,
      wants: [...(wantsByPerson.get(id)?.values() ?? [])]
        .map((w) => (types.has("Broker") && !BUYS.some((t) => types.has(t)) ? { ...w, forBuyer: true } : w)) // brokers buy for others
        .sort((a, b) => b.at.localeCompare(a.at)),
      sectors: options(p, "sector_of_interest"),
      ...whereIs(p, firmRecord),
      linkedin: text(p, "linkedin"),
      attioUrl: p.web_url ?? null,
    });
  }
  investors.sort((a, b) => b.added.localeCompare(a.added)); // newest first
  return { investors, places: [...places.values()], contacts };
}

// Reading all of Attio takes 5 to 15 seconds, so everyone gets a ready copy: once it is older than ten minutes the next
// visit still gets it at once, and it is renewed in the background.
export const getInvestors = unstable_cache(async () => {
  const { investors, places } = await loadPeople(false);
  return { investors, places };
}, ["investors-6"], { revalidate: 600 });
