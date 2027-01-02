// Who of the people without an investor type belongs in Our Network, and in which bucket. Kept: people at funds, banks and brokers, founders,
// people at companies we follow, lawyers and advisers, and friends or introductions the team wrote notes about. Everyone else in Attio's
// inbox (vendors, recruiters, payroll, newsletters, shops) is left out. Read from Attio: job title, bio (often the one on LinkedIn), firm, notes.

import { refs, text, type AttioRecord } from "@/lib/attio";
import { companies } from "@/lib/companies";
import { isVendor } from "@/lib/investorRelevance";
import { siteIdFor } from "@/lib/attioBlocks";
import outreach from "../../data/outreach.json";

const options = (r: AttioRecord | undefined, slug: string) => (r?.values[slug] ?? []).flatMap((v) => v.option?.title ?? []);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const INSIDER = "At a company we follow";
export const ADVISER = "Lawyer or adviser";
export const FRIEND = "Friend or introduction";

// Names that are also everyday words only count in full, so they are left to the other rules.
const EVERYDAY = new Set(["Accel", "Addition", "Benchmark", "Apollo", "Citi", "Pantheon", "Permira", "Invesco", "Redpoint", "Felicis", "Antler", "Flybridge"]);
const FIRMS = outreach.firms.map((f) => f.name.replace(/\s*[(/].*$/, "")).filter((n) => n.length > 3 && !EVERYDAY.has(n));
const KNOWN_FUND = new RegExp(`\\b(?:${FIRMS.map(escape).join("|")}|Neuberger|HarbourVest|StepStone|Coller|AlpInvest|Accel(?= |$)|Pantheon Ventures|a16z)\\b`);
const BANK = /\b(investment bank\w*|private bank\w*|broker-?dealer|placement agent|capital markets|brokerage|broker)\b/i;
const VENTURE = /\b(venture capital\w*|ventures|vc|venture partner|sequoia|accel|andreessen|a16z|founders fund|lightspeed|khosla|kleiner|greylock)\b/i;
const FUND = /\b(private equity|secondar(?:y|ies)|limited partners?|hedge fund|fund manag\w+|fund of funds|asset manage\w+|wealth manage\w+|wealth plans?|investment (?:team|officer|manager|firm|director|associate|professional|management)|direct investments|co-invest\w*|portfolio manager|experienced investor|angel invest\w*|investor relations|fundrais\w+|fund raising|private markets?|pre-ipo|gp strategic|head of equity|infrastructure fund|sovereign)\b/i;
const FAMILY = /\bfamily office|high-net-worth famil/i;
const INVESTOR = /\b(investor|investing|investments)\b/i;
const FUND_FIRM = /\b(capital|ventures?|vc|partners (?:fund|capital)|family office|private equity|asset management|investments?|investment (?:management|group)|wealth|securities|holdings fund)\b/i;
const NOT_FUND_FIRM = /\b(arrow|tax|audio|studio|insurance|law|llp|media|marketplace|software|recruit\w*|events?|association|university|real estate|realty|podcast|news|technolog\w*|solutions)\b/i;
const SENIOR = /^(?:senior |general |managing )?(?:managing director|partner|principal|general partner|md)\b/i;
const FOUNDER = /\b(founder|co-?founder|founding (?:team|partner|member)|ceo|chief executive\w*|entrepreneur)\b/i;
const LAW = /\b(counsel|attorney|lawyer|law firm|legal counsel|fund admin\w*|corporate secretary)\b/i;
const LAW_FIRM = /\b(llp|law (?:firm|group|offices?)|legal|latham|wilson sonsini|cooley|gunderson|fenwick|goodwin|orrick|lowenstein sandler|snell & wilmer|miller barondess|weinstein \+ klein)\b/i;
const DEAL_SERVICE = /\b(law|legal|counsel|attorney|fund admin\w*|administrat\w+|audit\w*|accounting|accountants?|tax|cfo|custod\w+|escrow|transfer agent|valuation|compliance|advis[eo]\w*|capital|securities|fund|investor\w*)\b/i;
const KNOWS = /\b(friend|business partner|partner of|introduced|introduction|invited by|met (?:at|in|through)|meet up|knows)\b/i;
// Payroll, software, recruiting, travel, property: they write to us, but they are no contacts.
const VENDOR_FIRM = /^(gusto|ramp$|mercury$|rippling|deel$|navan|docusign|intuit|luma|attio|substack|beehiiv|dan\.com|godaddy|linkedin|google|amazon|aws|microsoft|slack|zoom|notion|stripe atlas|brex|xfinity|fedex|ups|instagram|meta|facebook|wework|upwork|fiverr|gitlab|github|hubspot|apollo\.io|zoominfo|calendly|canva|adobe|dropbox|apple|uber|delta|united|wefunder|paperless post|force ?brands|gong|cision|carta|pitchbook|bloomberg|dow jones|forbes|eventbrite|partiful|meetup|tavus|bairesdev|bizkonnect|datum consulting|sollos|outbound solutions)\b/i;
const VENDOR_ROLE = /\b(account executive|sales (?:representative|rep|development|assistant|manager|director|executive)|sdr|bdr|customer success|recruit\w*|talent acquisition|hr|payroll|human resources|content consultant|virtual assistant|upwork|influencer|seo|web design\w*|lead generation|insurance|realtor|real estate (?:agent|broker)|(?:business|personal) banker|plumbing|physician|medical director|professor|student|meeting assistant)\b/i;
const LABELS: Record<string, string> = { GP: "GP", "LP/Allocator": "LP", "Family Office": "Family office", "Venture Fund": "VC", Institution: "Institutional", "Angel/operator": "Angel", Founder: "Founder", "Advisory firm": ADVISER };
const names = new Map(companies.map((c) => [c.id, c.name]));

/** The bucket, or null when they have nothing to do with our deals. */
export function networkType(person: AttioRecord, firm: AttioRecord | undefined): string | null {
  const types = options(person, "lp_fo_ria");
  if (types.includes("Founder")) return "Founder";
  if (types.includes("Supply")) return "Seller";
  const title = text(person, "job_title") ?? "";
  const bio = text(person, "description") ?? "";
  const notes = text(person, "arrow_context") ?? "";
  const firmName = (firm && text(firm, "name")) ?? "";
  // At a law firm everyone is a lawyer, whatever their bio says about capital markets.
  if (LAW.test(title) || LAW_FIRM.test(firmName)) return ADVISER;
  const label = bio.split(",").map((s) => LABELS[s.trim()]).find(Boolean);
  if (label) return label;
  const vendor = VENDOR_FIRM.test(firmName) || isVendor(firmName) || VENDOR_ROLE.test(`${title}\n${bio.slice(0, 200)}`);
  const about = `${title}\n${bio}`;
  if (!vendor || KNOWN_FUND.test(about)) {
    if (FAMILY.test(about) || FAMILY.test(firmName)) return "Family office";
    if (KNOWN_FUND.test(`${about}\n${firmName}`) && !/^ex\b|\bformer\b|\bex-/i.test(bio)) return BANK.test(about) ? "Broker" : VENTURE.test(about) ? "VC" : "Investment firm";
    if (FOUNDER.test(about)) return "Founder";
    if (BANK.test(about) || options(firm, "categories").includes("Investment Banking")) return "Broker";
    if (VENTURE.test(about)) return "VC";
    if (FUND.test(about) || INVESTOR.test(about)) return "Investment firm";
    if (FUND_FIRM.test(firmName) && !NOT_FUND_FIRM.test(firmName)) return VENTURE.test(firmName) ? "VC" : "Investment firm";
    if (names.has(siteIdFor(firmName) ?? "")) return INSIDER;
    if (SENIOR.test(title) && !firmName && text(person, "linkedin")) return "Investment firm"; // from the team's LinkedIn lists of fund partners
  }
  if (types.includes("Service Provider") && !vendor && DEAL_SERVICE.test(`${about}\n${firmName}\n${notes}`)) return ADVISER;
  if (!vendor && (notes || KNOWS.test(bio) || refs(person, "introduced").length || refs(person, "introduced_by").length || refs(person, "knows").length)) {
    if (FAMILY.test(notes)) return "Family office";
    return FRIEND;
  }
  return null;
}
