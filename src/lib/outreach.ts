// Who the team already knows at the firms on the Outreach tab, read live from Attio (server only).
// The firms and people themselves are in data/outreach.json. INTERNAL DATA: same switch as the Investors tab.

import { unstable_cache } from "next/cache";
import outreach from "../../data/outreach.json";
import { getAccessPeople } from "@/lib/accessPeople";
import { queryAll, refs, text, type AttioRecord } from "@/lib/attio";
import type { KnownContact, OutreachContacts, OutreachFirm } from "@/types/outreach";

// How a firm's name can start in Attio, when that is not simply its name here.
const ATTIO_NAMES: Record<string, RegExp> = {
  fidelity: /^(fidelity|fmr)\b/,
  jpmorgan: /^j\.? ?p\.? ?morgan/,
  pimco: /^(pimco|allianz)\b/,
  bny: /^(bny|bank of new york)\b/,
  ubs: /^ubs\b/,
  geode: /^geode capital/,
  ameriprise: /^(ameriprise|columbia threadneedle)/,
  tiaa: /^(tiaa|nuveen)\b/,
  aberdeen: /^(abrdn|aberdeen)\b/,
  "legal-general": /^(legal (&|and) general|l&g|lgim)\b/,
  "bank-of-america": /^(bank of america|bofa|merrill)\b/,
  citi: /^(citi|citigroup|citibank)\b/,
  rbc: /^(rbc|royal bank of canada)\b/,
  "julius-baer": /^(bank )?julius b(ä|ae|a)r/,
  pictet: /^(banque )?pictet\b/,
  a16z: /^(a16z|andreessen horowitz)/,
  accel: /^accel( partners)?$/,
  benchmark: /^benchmark( capital)?$/,
  nea: /^(nea|new enterprise associates)$/,
  gv: /^(gv|google ventures)\b/,
  ivp: /^(ivp|institutional venture partners)\b/,
  spark: /^spark capital$/,
  softbank: /^softbank\b/,
  ares: /^ares( management| capital)?\b(?!.*(wealth|venture))/,
  apollo: /^apollo( global.*)?$/,
  pantheon: /^pantheon( ventures)?$/,
  carlyle: /^(the )?carlyle/,
  "capital-group": /^(the )?capital group\b/,
  yc: /^(y combinator|yc)\b/,
  pear: /^pear (vc|ventures)\b/,
  redpoint: /^redpoint( ventures)?$/,
  crv: /^(crv|charles river ventures)\b/,
  usv: /^(usv|union square ventures)\b/,
  d1: /^d1 capital/,
  tcv: /^(tcv|technology crossover)\b/,
  addition: /^addition( capital| ventures)?$/,
  icg: /^(icg|intermediate capital)\b/,
  lgt: /^lgt\b/,
  mvp: /^(mvp|manhattan venture)\b/,
  "portfolio-advisors": /^(portfolio advisors|fs investments|future standard)\b/,
  dawson: /^(dawson partners|whitehorse liquidity)/,
  kkr: /^(kkr|kohlberg kravis)\b/,
  eqt: /^eqt\b/,
  cvc: /^cvc\b/,
  "sapphire-partners": /^sapphire (partners|ventures)/,
  "bdt-msd": /^(bdt|msd)\b/,
  cascade: /^cascade (asset|investment)/,
  nvidia: /^(nvidia|nventures)\b/,
  m12: /^(m12|microsoft)\b/,
  "intel-capital": /^intel( capital| corp.*)?$/,
  "salesforce-ventures": /^salesforce\b/,
  "cisco-investments": /^cisco\b/,
  "qualcomm-ventures": /^qualcomm\b/,
  samsung: /^samsung\b/,
  amazon: /^(amazon|aws)\b/,
  "dell-capital": /^dell\b/,
  "amd-ventures": /^(amd|advanced micro devices)\b/,
  "comcast-ventures": /^(comcast|nbcuniversal)\b/,
  sony: /^sony\b/,
  "toyota-ventures": /^toyota\b/,
  "bmw-i-ventures": /^bmw\b/,
  lockheed: /^lockheed\b/,
  rtx: /^(rtx|raytheon)\b/,
  "coinbase-ventures": /^coinbase\b/,
  snowflake: /^snowflake\b/,
  servicenow: /^servicenow\b/,
  bosch: /^(robert )?bosch\b/,
  qia: /^(qia|qatar investment)\b/,
};
// The same for the fund managers named on the company pages.
const FUND_NAMES: Record<string, RegExp> = { "capital-group": /^capital (research|international|world)/, ameriprise: /^columbia management/, tiaa: /^(teachers advisors|nuveen|tiaa)/, "franklin-templeton": /^franklin (advisers|templeton)/ };
const IGNORED_TAGS = new Set(["Blacklist", "Unethical", "Sociopath"]);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, "").trim();
const firstLast = (name: string) => {
  const words = plain(name).split(/ +/).filter((w) => w.length > 1);
  return `${words[0]} ${words[words.length - 1]}`;
};
const slugOf = (url: string | null) => {
  const slug = url?.match(/\/in\/([^/?#]+)/)?.[1];
  if (!slug) return null;
  try {
    return decodeURIComponent(slug).toLowerCase();
  } catch {
    return slug.toLowerCase();
  }
};

async function load(): Promise<OutreachContacts> {
  const firms = outreach.firms as OutreachFirm[];
  const [people, companies, named] = await Promise.all([queryAll("people", undefined, 12), queryAll("companies", undefined, 7), getAccessPeople([])]);

  const patterns = firms.map((f) => ({ id: f.id, re: ATTIO_NAMES[f.id] ?? new RegExp(`^${escape(f.name.toLowerCase().replace(/ [(/].*/, ""))}\\b`) }));
  const firmOfCompany = new Map<string, string>();
  for (const c of companies) {
    const name = text(c, "name")?.toLowerCase();
    const firm = name && patterns.find((p) => p.re.test(name));
    if (firm) firmOfCompany.set(c.id.record_id, firm.id);
  }

  const contact = (p: AttioRecord): KnownContact => {
    const last = [p.values.last_contacted?.[0]?.value, p.values.last_interaction?.[0]?.interacted_at].filter((v) => typeof v === "string");
    return {
      name: p.values.name?.[0]?.full_name?.replace(/\s+/g, " ").trim() ?? "",
      title: text(p, "job_title"),
      lastContact: last.sort().at(-1) ?? null,
      attioUrl: p.web_url ?? null,
    };
  };
  const bySlug = new Map<string, KnownContact>();
  const byFirm = new Map<string, KnownContact[]>();
  for (const p of people) {
    if ((p.values.tags ?? []).some((t) => IGNORED_TAGS.has(t.option?.title ?? ""))) continue;
    const known = contact(p);
    if (!known.name) continue;
    const slug = slugOf(text(p, "linkedin"));
    if (slug) bySlug.set(slug, known);
    const firm = firmOfCompany.get(refs(p, "company")[0] ?? "");
    if (firm) byFirm.set(firm, [...(byFirm.get(firm) ?? []), known]);
  }

  const result: OutreachContacts = { configured: true, firms: {}, people: {}, access: [] };
  for (const f of firms) {
    const here = byFirm.get(f.id) ?? [];
    for (const p of f.people) {
      const known = bySlug.get(slugOf(p.linkedin)!) ?? here.find((k) => firstLast(k.name) === firstLast(p.name));
      if (known) result.people[p.linkedin] = known;
    }
    const contacted = here.filter((k) => k.lastContact).sort((a, b) => b.lastContact!.localeCompare(a.lastContact!));
    if (contacted.length) result.firms[f.id] = contacted;
  }
  const cities = new Map(named.places.map((p) => [p.id, p.city]));
  for (const { id, name, groups, companies: held, linkedin, linkedinSearch, place } of named.access) {
    const vias = groups.includes("Institution") ? held.map((c) => c.via.toLowerCase()) : [];
    const firmIds = patterns.filter((p) => vias.some((v) => p.re.test(v) || FUND_NAMES[p.id]?.test(v))).map((p) => p.id);
    result.access.push({ id, name, groups, companies: held, linkedin, linkedinSearch, city: (place && cities.get(place)) || null, firmIds });
    const known = bySlug.get(slugOf(linkedin) ?? "");
    if (linkedin && known) result.people[linkedin] = known;
  }
  return result;
}

// Reading everyone takes 5 to 15 seconds, so visitors get a ready copy that is renewed in the background once an hour.
export const getOutreachContacts = unstable_cache(load, ["outreach-3"], { revalidate: 3600 });
