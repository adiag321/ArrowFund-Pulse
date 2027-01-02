// Our Network: everyone in Attio who has to do with our deals, with email and phone (server only). INTERNAL DATA, no sign-in: off together with the Investors tab.
import { gunzipSync, gzipSync } from "node:zlib";
import { unstable_cache } from "next/cache";
import { ASIAN_LABEL, loadPeople } from "@/lib/attioInvestors";
import type { Area, NetworkPerson } from "@/types/investor";

const AREAS: [Area, string[]][] = [
  ["Asia", "SG HK CN JP KR TW MO IN ID MY TH VN PH KH LA MM BD LK NP PK MN BN KZ UZ".split(" ")],
  ["Middle East", "AE SA QA KW BH OM IL JO LB TR IQ".split(" ")],
  ["Europe", "GB IE FR DE CH AT IT ES PT NL BE LU DK SE NO FI IS EE LV LT PL CZ SK HU RO BG GR CY MT SI HR RS UA MC LI AD SM GE AM GG JE IM GI".split(" ")],
  ["Americas", "US CA MX PR BR AR CL CO PE UY PA CR DO BS BM KY VG VI TC BB JM TT EC VE BO PY GT SV HN NI".split(" ")],
];
const areaOf = (country: string | null): Area | null => (country ? (AREAS.find(([, list]) => list.includes(country))?.[0] ?? "Elsewhere") : null);
const countryNames = new Intl.DisplayNames("en", { type: "region" });
const latest = (a: string | null, b: string | null) => ((a ?? "") > (b ?? "") ? a : b);

async function load(): Promise<NetworkPerson[]> {
  const { investors, places, contacts } = await loadPeople(true);
  const placeById = new Map(places.map((p) => [p.id, p]));
  const people: NetworkPerson[] = [];
  const byName = new Map<string, NetworkPerson[]>();
  for (const i of investors) {
    const place = i.place ? placeById.get(i.place) : undefined;
    const country = place?.country ?? i.country;
    const person: NetworkPerson = {
      id: i.id,
      name: i.name,
      firm: i.firm,
      jobTitle: i.jobTitle,
      types: i.types,
      lastContacted: i.lastContacted,
      linkedin: i.linkedin,
      attioUrl: i.attioUrl,
      wants: i.wants,
      ...contacts.get(i.id)!,
      where: place?.city ?? i.region ?? (country ? (countryNames.of(country) ?? country) : null),
      area: i.types.includes(ASIAN_LABEL) ? "Asia" : areaOf(country),
    };
    // Two records of one person: the same name, and not at two different firms.
    const key = i.name.toLowerCase();
    const twin = byName.get(key)?.find((o) => !o.firm || !person.firm || o.firm === person.firm);
    if (twin) {
      twin.firm ??= person.firm;
      twin.jobTitle ??= person.jobTitle;
      twin.linkedin ??= person.linkedin;
      twin.where ??= person.where;
      twin.area ??= person.area;
      twin.lastContacted = latest(twin.lastContacted, person.lastContacted);
      twin.types = [...new Set([...twin.types, ...person.types])];
      twin.emails = [...new Set([...twin.emails, ...person.emails])];
      twin.phones = [...new Set([...twin.phones, ...person.phones])];
      twin.wants.push(...person.wants.filter((w) => !twin.wants.some((o) => o.key === w.key)));
      continue;
    }
    byName.set(key, [...(byName.get(key) ?? []), person]);
    people.push(person);
  }
  return people;
}

// Packed, because Next keeps at most 2 MB per entry. Renewed in the background every ten minutes, like the investors.
const packed = unstable_cache(async () => gzipSync(JSON.stringify(await load())).toString("base64"), ["network-4"], { revalidate: 600 });
// The site has no sign-in, so emails and phone numbers only leave the server with NETWORK_CONTACTS=1. Someone known by email address alone is left out then.
const withContacts = process.env.NETWORK_CONTACTS === "1";
export const getNetwork = async (): Promise<NetworkPerson[]> => {
  const people: NetworkPerson[] = JSON.parse(gunzipSync(Buffer.from(await packed(), "base64")).toString());
  return withContacts ? people : people.filter((p) => !p.name.includes("@")).map((p) => ({ ...p, emails: [], phones: [] }));
};
