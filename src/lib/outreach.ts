// Who the team already knows at the firms on the Outreach tab, read live from Attio (server only).
// The firms and people themselves are in data/outreach.json. INTERNAL DATA: same switch as the Investors tab.

import { unstable_cache } from "next/cache";
import outreach from "../../data/outreach.json";
import { getAccessPeople } from "@/lib/accessPeople";
import { listEntries, queryAll, refs, text, type AttioRecord } from "@/lib/attio";
import { MAILBOX } from "@/lib/investorRelevance";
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
  carlyle: /^((the )?carlyle|alpinvest)/,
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
  neuberger: /^(neuberger|nb (alternatives|capital|private))\b/,
  "founders-fund": /^(the )?founders fund\b/,
  sequoia: /^sequoia\b(?! heritage)/,
  "franklin-templeton": /^(franklin templeton|fiduciary trust international)\b/,
  schroders: /^schroders?\b/,
  alliancebernstein: /^(alliancebernstein|bernstein private)/,
  "td-securities": /^td (securities|cowen)\b/,
  wedbush: /^wedbush\b/,
  citizens: /^citizens (private )?bank\b/,
  alti: /^alti tiedemann\b/,
  "ap-moller": /^a\.?p\.? m(o|ø)ller\b/,
  hollyport: /^hollyport\b/,
  hillhouse: /^hillhouse\b/,
  "1789-capital": /^1789 capital/,
  parafi: /^parafi\b/,
  galaxy: /^galaxy( digital| ventures)?$/,
  "500-global": /^500 (global|startups)\b/,
  portage: /^portage( ventures)?$/,
  genting: /^(genting|resorts world)\b/,
  kkr: /^(kkr|kohlberg kravis)\b/,
  eqt: /^eqt\b/,
  cvc: /^(cvc|glendower)\b/,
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
// Work email endings, for people whose company is not filled in.
const EMAIL_ENDINGS: Record<string, string> = {
  "scotiawealth.com": "scotiabank", "citizensprivatebank.com": "citizens", "rwi.genting": "genting", "nb.com": "neuberger", "gs.com": "goldman-sachs",
  "jpmorgan.com": "jpmorgan", "morganstanley.com": "morgan-stanley", "ubs.com": "ubs", "wellsfargo.com": "wells-fargo", "barclays.com": "barclays",
};
// The team's LinkedIn campaign: every entry has the employer, and an event once someone accepted or wrote back.
const LINKEDIN_LIST = "13bfe4a2-f2b6-4a27-bdea-77906a73ec06";
const ACCEPTED = "CONNECTION_REQUEST_ACCEPTED";
const PAST = /\b(ex|former|formerly|previously|past|alum\w*)\b/i;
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

/** "Partner at Sequoia Capital | Board member" -> "sequoia capital". Nothing for a job they have left. */
function employerIn(line: string | null): string | null {
  const [, before, after] = line?.split("\n")[0].match(/^(.{0,80}?)(?:\bat |@ ?)(.+)$/) ?? [];
  return !after || PAST.test(before) ? null : after.split(/[|,;·(–—]| - |(?<=\w{3})\.(?:\s|$)/)[0].trim().toLowerCase();
}

const isKnown = (k: KnownContact) => !!(k.lastContact || k.linkedinSince);
/** Of two records of one person the one with the latest contact, with the LinkedIn date of either. */
function closer(a: KnownContact, b: KnownContact | undefined): KnownContact {
  if (!b) return a;
  const [first, second] = (a.lastContact ?? "") >= (b.lastContact ?? "") ? [a, b] : [b, a];
  return { ...first, title: first.title ?? second.title, linkedinSince: first.linkedinSince ?? second.linkedinSince };
}

async function load(): Promise<OutreachContacts> {
  const firms = outreach.firms as OutreachFirm[];
  const [people, companies, named, campaign] = await Promise.all([
    queryAll("people", undefined, 12),
    queryAll("companies", undefined, 7),
    getAccessPeople([]),
    listEntries(LINKEDIN_LIST),
  ]);

  const patterns = firms.map((f) => ({ id: f.id, re: ATTIO_NAMES[f.id] ?? new RegExp(`^${escape(f.name.toLowerCase().replace(/ [(/].*/, ""))}\\b`) }));
  const firmNamed = (name: string | null | undefined) => (name ? patterns.find((p) => p.re.test(name.toLowerCase().trim()))?.id : undefined);
  const firmOfCompany = new Map<string, string>();
  const withName = new Set<string>();
  for (const c of companies) {
    const firm = firmNamed(text(c, "name"));
    if (text(c, "name")) withName.add(c.id.record_id);
    if (firm) firmOfCompany.set(c.id.record_id, firm);
  }

  // What the LinkedIn campaign says about a person: where they work, and since when we are connected.
  const onLinkedin = new Map<string, { firm?: string; title?: string; since?: string; reply?: string }>();
  for (const { parent_record_id: id, entry_values: v } of campaign) {
    const read = (field: string) => {
      const x = v[`n_d_d_l_heyreach_${field}`]?.[0];
      const value = x?.value ?? x?.option?.title;
      return typeof value === "string" ? value : undefined;
    };
    const seen = onLinkedin.get(id) ?? {};
    const [event, at] = [read("event_type"), read("timestamp")];
    const reply = event?.includes("REPLY_RECEIVED") ? at : undefined;
    const since = event === ACCEPTED || reply ? at : undefined;
    onLinkedin.set(id, {
      firm: seen.firm ?? firmNamed(read("company_name")),
      title: seen.title ?? read("position"),
      since: [seen.since, since].filter((d) => d !== undefined).sort()[0],
      reply: [seen.reply, reply].filter((d) => d !== undefined).sort().at(-1),
    });
  }
  const firmOf = (p: AttioRecord) => {
    const company = refs(p, "company")[0] ?? "";
    const sure = firmOfCompany.get(company) ?? onLinkedin.get(p.id.record_id)?.firm;
    if (sure || withName.has(company)) return sure;
    return (
      firmNamed(employerIn(text(p, "job_title"))) ??
      firmNamed(employerIn(text(p, "description"))) ??
      p.values.email_addresses?.map((e) => EMAIL_ENDINGS[e.email_domain ?? ""]).find(Boolean)
    );
  };

  const contact = (p: AttioRecord): KnownContact => {
    const linkedin = onLinkedin.get(p.id.record_id);
    const last = [p.values.last_contacted?.[0]?.value, p.values.last_interaction?.[0]?.interacted_at, linkedin?.reply].filter((v) => typeof v === "string");
    return {
      name: p.values.name?.[0]?.full_name?.replace(/\s+/g, " ").replace(/ [-|] .*$/, "").replace(/^'|'$/g, "").trim() ?? "",
      title: text(p, "job_title") ?? linkedin?.title ?? null,
      lastContact: last.sort().at(-1) ?? null,
      linkedinSince: linkedin?.since,
      attioUrl: p.web_url ?? null,
    };
  };
  const bySlug = new Map<string, KnownContact>();
  const byFirm = new Map<string, Map<string, KnownContact>>();
  for (const p of people) {
    if ((p.values.tags ?? []).some((t) => IGNORED_TAGS.has(t.option?.title ?? ""))) continue;
    const known = contact(p);
    if (/^\w{0,2}$/.test(known.name) || MAILBOX.test(known.name)) continue;
    const slug = slugOf(text(p, "linkedin"));
    if (slug) bySlug.set(slug, closer(known, bySlug.get(slug)));
    const firm = firmOf(p);
    if (!firm || firmNamed(known.name) === firm) continue; // the second: the firm's own mailbox
    // Some people are in Attio twice: once from the campaign, once from our emails.
    const here = byFirm.get(firm) ?? new Map<string, KnownContact>();
    // "Jane CFA": the surname is missing, so the profile tells people apart.
    const who = / (CFA|CFP|CAIA|CPA|MSF|MBA|FRM)\W*$/.test(known.name) ? (slug ?? p.id.record_id) : firstLast(known.name);
    byFirm.set(firm, here.set(who, closer(known, here.get(who))));
  }

  const result: OutreachContacts = { configured: true, firms: {}, saved: {}, people: {}, access: [] };
  for (const f of firms) {
    const here = [...(byFirm.get(f.id)?.values() ?? [])];
    for (const p of f.people) {
      const known = bySlug.get(slugOf(p.linkedin)!) ?? here.find((k) => firstLast(k.name) === firstLast(p.name));
      if (known) result.people[p.linkedin] = known;
    }
    const date = (k: KnownContact) => k.lastContact ?? k.linkedinSince ?? "";
    const known = here.filter(isKnown).sort((a, b) => date(b).localeCompare(date(a)));
    const saved = here.filter((k) => !isKnown(k)).sort((a, b) => a.name.localeCompare(b.name));
    if (known.length) result.firms[f.id] = known;
    if (saved.length) result.saved[f.id] = saved;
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
export const getOutreachContacts = unstable_cache(load, ["outreach-5"], { revalidate: 3600 });
