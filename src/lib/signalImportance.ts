// What is left out of the Market Signals tab: companies in places the team does not work with (India and the rest of South Asia, Africa, and
// Cambodia and its neighbours), local businesses, and headlines that are not news. Never by size: a small round today may be the big company of tomorrow.
// Typing a name in the search box still finds everything.
import type { Signal } from "@/types/signal";

const SOUTH_ASIA =
  "Indian?|Bharat|Bengaluru|Bangalore|Mumbai|(?:New )?Delhi|Gurugram|Gurgaon|Noida|Hyderabad|Chennai|Pune|Kolkata|Coimbatore|Ahmedabad|Jaipur|Kerala|Karnataka|Goa|crores?|lakhs?|DRHP|SEBI|Pvt|Peak XV|Chiratae|Anand Mahindra|Nikhil Kamath|Sugar\\.fit|Pakistani?|Karachi|Lahore|Islamabad|Bangladeshi?|Dhaka|Sri Lankan?|Colombo|Nepal(?:i|ese)?|Kathmandu";
const SOUTHEAST_ASIA = "Cambodian?|Phnom Penh|Laos|Laotian|Myanmar|Yangon|Vietnam(?:ese)?|Hanoi|Ho Chi Minh|Indonesian?|Jakarta|Philippines?|Filipino|Manila|Thailand|Thai|Bangkok|Malaysian?|Kuala Lumpur";
const AFRICA =
  "(?<!South )African?|Nigerian?|Lagos|Abuja|Kenyan?|Nairobi|Ghana(?:ian)?|Accra|Egypt(?:ian)?|Cairo|South African?|Johannesburg|Cape Town|Ethiopian?|Addis Ababa|Ugandan?|Kampala|Tanzanian?|Rwandan?|Kigali|Senegal(?:ese)?|Dakar|Ivory Coast|Ivorian|C[oô]te d[’']Ivoire|Cameroon(?:ian)?|Moroccan?|Morocco|Casablanca|Tunisian?|Algerian?|Zambian?|Zimbabwe(?:an)?|Botswana|Namibian?|Mozambique|Angolan?|Congo(?:lese)?|Malawi|Benin|Togo|naira";
const PLACE = new RegExp(`\\b(?:${SOUTH_ASIA}|${SOUTHEAST_ASIA}|${AFRICA})\\b|₹|₦|🇮🇳|🇳🇬|🇰🇭|\\bRs\\.? ?\\d`, "i");
// These write about companies there only, often without saying where they are.
const LOCAL_OUTLET =
  /\b(inc42|entrackr|yourstory|dailyhunt|startup pedia|know startup|exchange4media|bharat|odisha|DD News|indian (retailer|startup)|apparel resources|ET Entrepreneur|vccircle|medianama|SCC online|techcabal|disrupt africa|techpoint|nairametrics|business hallmark|business insider africa|vietcetera|vnexpress|khmer|phnom penh|dealstreetasia)\b/i;
// These mostly do, but also report on companies from everywhere: only their own story goes, unless it names another place.
const WIDER_OUTLET = /\b(moneycontrol|live ?mint|ndtv|news18|hindustan|economic times|times of india|india today|business today|business standard|siliconindia|outlook business|mercomindia|africa)\b/i;
const OTHER_PLACE = /\b(US|U\.S\.|American?|UK|British|Europe(?:an)?|Israeli?|Japan(?:ese)?|China|Chinese|German|French|Canadian|Silicon Valley|San Francisco|New York)\b|\b[\w-]+-based\b/;
const isFromThere = (title: string, source: string) => PLACE.test(title) || LOCAL_OUTLET.test(source);
/** In a place the team does not work with. For companies nobody here follows only. */
const isElsewhere = (title: string, source: string) => isFromThere(title, source) || (WIDER_OUTLET.test(source) && !OTHER_PLACE.test(title));
export const isElsewhereAddress = (address: string) => PLACE.test(address);

/** Not news about the company, even one we follow: share tips, quizzes, contests. */
export const isNoise = (title: string) =>
  (/\b[A-Z]{3,5} Stock\b/.test(title) && !/\bfiles for IPO\b/i.test(title)) || /\bstock crash\b|\bjim cramer\b|\bquiz\b|trading competition|job openings|\bneed to know\b|\bnow free\b|\bfree for everyone\b/i.test(title);

// Nobody can buy shares in these: shops, venues and people.
const LOCAL = /\b(restaurants?|brunch|diner|bar and grill|pizzeria|italian staple|brewery|brewing|hotels?|landmark|rapper|actor|actress|franchisee|gyms?|fire apparatus|trucking|dividend|music venue|klub|care provider|healthcare provider operating)\b/i;
export const isLocal = (s: Signal) => !s.bulk && ["bankruptcy", "ma", "sale", "trouble", "funding"].includes(s.type) && LOCAL.test(s.title) && !/\b(startup|software|AI|robot\w*|tech|platform|app)\b/i.test(s.title);

const nameKey = (s: Signal) => s.companyName.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Without the companies that any story places elsewhere: the next outlet often doesn't say so. `followed`: ids that always stay. */
export function onlyRelevant(signals: Signal[], followed = new Set<string>()): Signal[] {
  const keep = (s: Signal) => !!s.companyId || followed.has(s.id);
  const elsewhere = new Set(signals.filter((s) => !keep(s) && s.companyName && isFromThere(s.title, s.sourceName)).map(nameKey));
  return signals.filter((s) => keep(s) || (!isElsewhere(s.title, s.sourceName) && !elsewhere.has(nameKey(s)) && !isLocal(s)));
}
