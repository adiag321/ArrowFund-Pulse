// Which Attio people without an investor type still belong in the Investors tab. Attio holds thousands
// of contacts (vendors, lawyers, sales reps, newsletters, imported lists); someone is kept only if Arrow
// has been in touch with them AND their firm, label, title or notes say they invest or broker deals.

import { refs, text, type AttioRecord } from "@/lib/attio";

const options = (r: AttioRecord | undefined, slug: string) => (r?.values[slug] ?? []).flatMap((v) => v.option?.title ?? []);

// "Firm type" on the company
const FIRM_TYPES: Record<string, string> = {
  VC: "VC",
  "Family office": "Family office",
  "RIA / Wealth manager": "RIA",
  "Growth / PE": "Private equity",
  "Secondaries fund": "Secondaries fund",
  "Fund of funds / Allocator": "Institutional",
  "Sovereign / Pension / Endowment": "Institutional",
};
const BROKER_FIRM_TYPES = ["Placement agent / Intermediary", "Private bank / Broker-dealer"];
const BUYER_ROLES = ["LP prospect", "Buyer", "Co-investor"]; // "Arrow role" on the company
// What people picked on an event or inquiry form, saved as their description
const LABELS: Record<string, string> = {
  GP: "GP",
  "LP/Allocator": "LP",
  "Family Office": "Family office",
  "Venture Fund": "VC",
  Institution: "Institutional",
  "Angel/operator": "Angel",
};

const FUND_CATEGORIES = ["Venture Capital", "Investment Management", "Asset Management"];
const NOT_A_FUND = ["Legal Services", "Publishing", "Broadcasting", "Media", "Accounting", "Non-Profit & Philanthropy", "Events"];
// Vendors and our own firm that Attio's categories describe as investment companies
const VENDORS = /^(carta|pitchbook|bloomberg|allocations|sydecar|arrow ?fund|fintrx|caplight|deal memo|thinksuite|originalis|covalent media|light brand|abstra|cushman|cbre|charles dunn|dc finance|partner to cfos|.*\bcommission$|securities institute|intelligo|marsh$|winged keel|apex group|mercor$|rhino\.fi)/i;

const BROKER_FIRMS = /\b(securities|cantor|capital markets|lafferty|delmorgan|citicourt|norvian)\b/i;
const NOT_BROKER_FIRMS = /^acre investment/i; // marked as a source in Attio, but a fund

const NOT_AN_INVESTOR_ROLE =
  /\b(sales|marketing|business development|recruit\w*|talent|human resources|hr|people|assistant|p\.?a|e\.?a|counsel|attorney|lawyer|paralegal|legal|compliance|account(ing|ant)?|bookkeeper|controller|operations|support|customer|client (service|success)\w*|engineer\w*|developer|technology officer|cto|design\w*|product|events?|communications?|public relations|office manager|land manager|investor relations|intern|editor|journalist|physician|student)\b/i;
const INVESTOR_TITLE = /\b(investor|general partner|portfolio manager|chief investment officer|cio|private equity|venture capital|family office)\b/i;
const INVESTS = /\b(family office|angel investor|-based investor|buy interest|looking to buy|wants to buy|buyer|investor at)\b/i;
const MIDDLEMAN = /\b(intermediary|broker|placement agent)\b/i;
const PLACEHOLDER = /\b(form|LPs)$/; // "LP form": a note, not a person
export const MAILBOX = /\b(admin|info|team|support|no-?reply|newsletter|events?|invest|investors|investor relations|notifications?|hello|contact|office|opportunities|ops|project|services)\b/i;

// An unsorted firm that invests, going by its name or its email domain
const FUND_NAME = /\b(capital|ventures?|vc|family office|private equity|equity partners|asset management|investments?|investment (management|group|ag)|wealth management)\b/i;
const FUND_DOMAIN = /(capital|ventures|familyoffice|equity)(partners|group)?\.|vc\.com$|\.(vc|capital)$/i;
const NOT_FUND_NAME = /\b(arrow|tax|audio|av|studio|insurance|law|llp|media|marketplace|software|platform|consult\w*|recruit\w*|events?|summit|association|institute|university|real estate|realty|club|podcast|news)\b/i;
const FREE_MAIL = /^(gmail|yahoo|outlook|hotmail|icloud|aol|me|live|protonmail|proton)\./i;
const fundName = (firmName: string, domain: string) =>
  !NOT_FUND_NAME.test(firmName) && (FUND_NAME.test(firmName) || (!FREE_MAIL.test(domain) && FUND_DOMAIN.test(domain)));

/** Any trace of contact in Attio: an email, a meeting, a call or WhatsApp. */
export const wasContacted = (person: AttioRecord) =>
  ["last_contacted", "last_interaction"].some((slug) => person.values[slug]?.length) || Number(person.values.whatsapp_messages_sent?.[0]?.value ?? 0) > 0;

/** Added by hand (not by the email sync), and what is on file is nothing yet or is about investing. */
export function isUnsortedAddition(person: AttioRecord, name: string): boolean {
  const byHand = person.values.created_by?.[0]?.referenced_actor_type !== "system";
  if (!byHand || name.includes("@") || plain(name).length < 3 || MAILBOX.test(name) || PLACEHOLDER.test(name)) return false;
  const about = ["job_title", "description", "arrow_context"].map((slug) => text(person, slug) ?? "").join(" ");
  if (NOT_AN_INVESTOR_ROLE.test(text(person, "job_title") ?? "")) return false;
  return about.trim() ? /\b(secondar(y|ies)|co-invest\w*|financing|investors?|lazard|private bank)\b/i.test(about) : !refs(person, "company").length;
}

const NO_PERSON = /^(?:(?:no-?reply|do-?not-?reply|admin|info|team|support|newsletter|notifications?|hello|contact|office|sales|billing|accounts?|invoices?|marketing|events?|press|help|service|mail|updates?|news|alerts?)\b|[\w.+-]*(?:no-?reply|notification|calendar-|unsubscribe|bounce)[\w.+-]*@)/i;
export const isVendor = (firmName: string) => VENDORS.test(firmName);

/** A shared address or a machine, not a person. */
export const isMailbox = (nameOrEmail: string) => !nameOrEmail.trim() || /\bvia\b|on behalf of|^project\b|escrow|paying agent/i.test(nameOrEmail) || NO_PERSON.test(nameOrEmail) || PLACEHOLDER.test(nameOrEmail);

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Investor type for an untyped person, or null when they should be left out. */
export function untypedInvestorType(person: AttioRecord, name: string, firm: AttioRecord | undefined): string | null {
  const firmName = (firm && text(firm, "name")) || "";
  if (name.includes("@") || plain(name).length < 3 || MAILBOX.test(name) || VENDORS.test(firmName)) return null;
  const shortFirm = plain(firmName.replace(/\s*&\s*co\b\.?$/i, ""));
  if (shortFirm && plain(name).startsWith(shortFirm.length > 5 ? shortFirm : plain(firmName))) return null; // the firm's own mailbox
  const title = text(person, "job_title") ?? "";
  const about = text(person, "description") ?? "";
  if (/executive assistant/i.test(about) || /^EA\b/.test(about)) return null;

  const firmTypes = options(firm, "firm_type");
  const roles = options(firm, "arrow_role");
  const categories = options(firm, "categories");
  const isBroker =
    !NOT_BROKER_FIRMS.test(firmName) &&
    (BROKER_FIRMS.test(firmName) ||
      firmTypes.some((t) => BROKER_FIRM_TYPES.includes(t)) ||
      (firmTypes.length === 0 && roles.includes("Intermediary / Source") && !roles.some((r) => BUYER_ROLES.includes(r))));
  // At a broker, sales and business development are the people who do the deals.
  if (NOT_AN_INVESTOR_ROLE.test(isBroker ? title.replace(/\b(sales|business development)\b/gi, "") : title)) return null;
  const label = about.split(",").map((s) => LABELS[s.trim()]).find(Boolean);
  if (label) return label;

  if (isBroker) return "Broker";
  const byFirm = firmTypes.map((t) => FIRM_TYPES[t]).find(Boolean);
  if (byFirm) return byFirm;
  if (firmTypes.length > 0) return null; // operating companies
  const isFund =
    FUND_CATEGORIES.some((c) => categories.includes(c)) &&
    !NOT_A_FUND.some((c) => categories.includes(c)) &&
    !(categories.includes("Real Estate") && !categories.includes("Venture Capital") && !categories.includes("Investment"));
  const fundType = categories.includes("Venture Capital") ? "VC" : "Asset manager";
  if (roles.some((r) => BUYER_ROLES.includes(r))) return isFund ? fundType : "Other buyer";
  if (roles.length > 0) return null; // service providers, sellers
  if (isFund) return fundType;
  if (categories.includes("Investment Banking") && !NOT_A_FUND.some((c) => categories.includes(c))) return "Broker";

  const notes = text(person, "arrow_context") ?? "";
  const domain = person.values.email_addresses?.[0]?.email_domain ?? "";
  if (MIDDLEMAN.test(notes) || MIDDLEMAN.test(about)) return "Broker";
  if (/family office/i.test(notes) || /family office/i.test(title)) return "Family office";
  if (INVESTS.test(notes) || (refs(person, "company").length === 0 && (INVESTOR_TITLE.test(title) || INVESTS.test(about)))) return "Other buyer";
  if (categories.some((c) => NOT_A_FUND.includes(c))) return null;
  if (fundName(firmName, domain)) return /\b(ventures?|vc)\b/i.test(`${firmName} ${domain}`) || /ventures|vc\.com/i.test(domain) ? "VC" : "Investment firm";
  return null;
}
