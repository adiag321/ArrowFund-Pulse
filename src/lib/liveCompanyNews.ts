// Live news for one company, read from Google News when its page is opened (cached for an hour by
// /api/company-news/[companyId]). Google News indexes the outlets the team follows, including ones
// with no usable feed of their own (PitchBook, Bloomberg, X, LinkedIn...): headline + link only.
//
// These articles are display-only: they are not written to Blob, so they never reach
// valuationSignals/revenueSignals and cannot change a company's numbers.

import Parser from "rss-parser";
import { mergeNewest } from "./companyNewsFetcher";
import { escapeRegex, toArticle } from "./newsFetcher";
import type { Article } from "@/types/article";

const MAX_ARTICLES = 25;
export const SOCIAL_LEAD = 120; // a post must name the company this early on, or it only mentions it in passing
const MAX_SOCIAL = 5; // X/LinkedIn posts far outnumber articles for the big names
const TIMEOUT_MS = 8000;

const OUTLETS = [
  "finance.yahoo.com", "bloomberg.com", "cnbc.com", "techcrunch.com", "pitchbook.com", "privateequityinternational.com",
  "tradingview.com", "morningstar.com", "alpha-sense.com", "forgeglobal.com", "hiive.com",
];
const SOCIAL = ["x.com", "twitter.com", "linkedin.com"];
export const SOCIAL_SOURCE = /^(X|Twitter|LinkedIn)\b/;

// What headlines call a company, where that differs from our name.
const NEWS_NAMES: Record<string, string> = {
  "anduril-industries": "Anduril",
  "zipline-international": "Zipline",
  "varda-space-industries": "Varda",
  "sila-nanotechnologies": "Sila",
  "higgsfield-ai": "Higgsfield",
  "mistral-ai": "Mistral",
  "skild-ai": "Skild",
  "positron-ai": "Positron",
  "sesame-ai": "Sesame",
  "sunday-robotics": "Sunday Robotics",
  "apex-space": "Apex",
  "vast-space": "Vast",
  "chaos-industries": "CHAOS Industries",
  "helion-energy": "Helion",
  "erebor-bank": "Erebor",
  "fluidstack": "Fluidstack",
  "moonshot-ai": "Moonshot",
  "grafana-labs": "Grafana",
  "colossal-biosciences": "Colossal",
  "generalist-ai": "Generalist",
  "bitwise-asset-management": "Bitwise",
  "tevel-aerobotics": "Tevel",
  "grayscale-investments": "Grayscale",
  "ro-health": "Ro",
  "fetch-rewards": "Fetch",
  "phenom-people": "Phenom",
  "blockchain-com": "Blockchain.com",
};

// Names that are also everyday words (or teams, places, people), with words that identify the
// company. Their headlines must use the name capitalised AND contain one of these or a BUSINESS word.
export const AMBIGUOUS: Record<string, string> = {
  ramp: "fintech|corporate card|spend management",
  crusoe: "data center|AI|cloud|energy",
  fanatics: "Rubin|sportsbook|collectibles|merchandise|Topps",
  "zipline-international": "drone|delivery",
  ripple: "XRP|crypto|stablecoin|RLUSD|Garlinghouse",
  rippling: "HR|payroll|Parker Conrad|software",
  perplexity: "AI|search|Comet|Srinivas",
  lambda: "GPU|AI cloud|Nvidia|data center",
  discord: "app|chat|gaming|users",
  kraken: "crypto|exchange|bitcoin",
  abridge: "AI|clinical|health",
  glean: "AI|enterprise|Arvind Jain",
  upgrade: "fintech|Laplanche|personal loan",
  mercury: "bank|fintech|Akhund",
  harness: "DevOps|Jyoti Bansal|software delivery",
  alchemy: "blockchain|web3|crypto|developer platform",
  postman: "API|developer",
  motive: "fleet|trucking|dashcam",
  attentive: "SMS|marketing",
  deel: "HR|payroll|Bouaziz|hiring|employer of record|Rippling|startup|valuation|IPO",
  dragos: "cybersecurity|OT|industrial",
  greenlight: "debit card|kids|fintech",
  plenty: "vertical farm|indoor farm|strawberr",
  acorns: "investing app|fintech|Noah Kerner",
  sierra: "AI|Bret Taylor|agents",
  saronic: "autonomous|vessel|Navy|shipbuild",
  huntress: "cybersecurity|threat|security",
  fever: "ticketing|Candlelight|live entertainment|experiences",
  exa: "AI search|search engine|API",
  cognition: "Devin|Windsurf|AI coding|Scott Wu",
  modal: "AI infrastructure|serverless|GPU",
  hadrian: "factory|factories|defense|manufactur",
  hark: "AI|Adcock",
  radiant: "nuclear|reactor|microreactor",
  epirus: "Leonidas|microwave|drone",
  cresta: "AI|contact center",
  "1x": "robot|humanoid|NEO",
  "varda-space-industries": "space|capsule|orbit|reentry",
  "sila-nanotechnologies": "battery|anode|silicon",
  "discovery-loop": "AI|startup",
  harvey: "legal AI|AI|law firm|legal tech",
  plaid: "fintech|bank|open banking|Perret",
  "chaos-industries": "defense|radar|counter-drone",
  atoms: "Kalanick|robot|kitchen",
  redis: "database|cache|software|AI",
  instinct: "AI assistant|AI",
  fal: "generative|AI|media",
  decagon: "AI|customer service|agents",
  prometheus: "Bezos|Bajaj|AI",
  "harbinger-motors": "electric|EV|truck|chassis",
  cohere: "AI|enterprise|Aidan Gomez|Aleph Alpha",
  icon: "3D-print|3D print|homebuild|robotic construction",
  synchron: "brain|BCI|neuro",
  simile: "AI|simulation",
  "sunday-robotics": "robot",
  "sesame-ai": "AI|voice|glasses",
  "apex-space": "satellite",
  bolt: "checkout|Breslow|one-click",
  "vast-space": "station|Haven|orbit",
  notion: "productivity|AI|workspace|Ivan Zhao",
  temporal: "durable execution|software|developer|AI",
  foundation: "humanoid|robot|Phantom",
  armada: "edge|data center|Starlink|modular",
  quince: "apparel|retail|e-commerce|direct-to-consumer",
  republic: "crowdfunding|tokeniz|investing platform|crypto",
  arc: "Circle|stablecoin|blockchain",
  blacksmith: "CI|developer|GitHub",
  humanoid: "HMND|London|Schaeffler",
  "generalist-ai": "robot|AI",
  rainmaker: "cloud seeding|weather|Doricko",
  moove: "Uber|fleet|mobility|robotaxi",
  toss: "Viva Republica|Korea|fintech",
  carta: "cap table|equity management|startup|Henry Ward",
  nominal: "hardware testing|engineering|defense|test data",
  emulate: "organ-on|organ on|Organ-Chip",
  plata: "Mexico|bank|fintech|neobank",
  betr: "Jake Paul|sports betting|fantasy|gaming|microbetting",
  whatnot: "livestream|live shopping|auction|marketplace",
  etched: "AI chip|chip|Sohu|transformer",
  lovable: "vibe cod|AI|app builder|Osika",
  canva: "design|AI|Perkins|software",
  tether: "USDT|stablecoin|crypto|Ardoino",
  dexterity: "robot",
  "positron-ai": "chip|inference|AI",
  parasail: "AI|inference|GPU",
  anaconda: "Python|data science|AI|software",
  bugatti: "Rimac|hypercar|Tourbillon|automaker",
  podium: "AI|local business|software",
  "general-matter": "uranium|enrichment|nuclear",
  "base-power": "battery|Texas|energy|Dell",
  "standard-bots": "robot",
  "mach-industries": "defense|drone|missile|Thornton",
  "core-automation": "AI|robot",
  "space-markets": "Coinbase|prediction|futures",
  "general-intuition": "AI|Medal|world model",
  "the-nuclear-company": "reactor|nuclear|utility",
  "the-boring-company": "tunnel|Musk|Loop|Vegas",
  warhound: "dog|Colossal|Lamm",
  destinus: "missile|drone|defen[cs]e",
  "vast-data": "AI|storage|data|Nvidia",
  fractile: "chip|AI|inference",
  "moonshot-ai": "Kimi|China|Chinese|AI",
  "persona-ai": "humanoid|robot",
  "flapping-airplanes": "AI|lab|research",
  terranova: "San Rafael|flood|lift|robot",
  "relativity-space": "rocket|Terran|Schmidt|launch",
  "applied-intuition": "autonom|defense|vehicle|AI",
  "colossal-biosciences": "mammoth|de-extinct|dire wolf|Lamm|dodo",
  "atomic-machines": "manufactur|MEMS|micro",
  "atomic-industries": "tool|manufactur|mold",
  "axiom-space": "station|spacesuit|NASA|astronaut",
  "american-terawatt": "power|data center|energy",
  "erebor-bank": "bank|Luckey",
  helsing: "defen[cs]e|drone|AI|Ek",
  brinc: "drone|police",
  "firestorm-labs": "drone|defense",
  "fuse-energy": "energy|electricity|gas|UK",
  exowatt: "solar|data center|energy|AI",
  "grayscale-investments": "bitcoin|ETF|crypto|IPO|trust",
  flex: "rent|renters|payments",
  branch: "deep link|mobile|attribution|Alex Austin",
  affinity: "CRM|relationship intelligence|deal",
  honeycomb: "observability|developer|Charity Majors",
  lucid: "Lucidchart|Lucid Software|Lucidspark|diagram",
  viz: "Viz\\.ai|stroke|clinical|AI",
  writer: "enterprise AI|generative AI|May Habib|AI agents",
  sigma: "Sigma Computing|analytics|data warehouse|Snowflake",
  calm: "meditation app|sleep app|mental health|mindfulness",
  kin: "home insurance|insurer|insurtech|Kin Insurance",
  pave: "compensation|salary|Matt Schulman",
  outreach: "sales engagement|sales AI|sales platform|revenue|Medina",
  seismic: "sales enablement|enablement|Highspot",
  ledger: "hardware wallet|crypto|wallet|bitcoin|Gauthier",
  deputy: "shift|workforce|scheduling",
  handshake: "career|college|students|AI training|Garrett Lord",
  "fetch-rewards": "rewards|receipt|shopper|Wes Schroll",
  tonal: "fitness|home gym|strength",
  rogo: "AI|finance|bank",
  cartesia: "voice|AI|speech",
  "upside-foods": "cultivated|meat|chicken",
  mainspring: "generator|energy|power",
  minio: "storage|AI|data",
  incode: "identity|biometric|fraud|deepfake",
  gametime: "tickets|ticketing",
  outdoorsy: "RV|camp",
  betterment: "robo-advis|invest|savings",
  webflow: "website|web|AI|software",
  pendo: "software|product analytics|AI",
  creditas: "Brazil|lending|loan|fintech",
  narvar: "returns|retail|delivery|e-commerce",
  conviva: "streaming|video|analytics",
  crexi: "real estate|commercial",
  finix: "payments|processor|fintech",
  mirendil: "AI|startup",
  aledade: "primary care|Medicare|doctors|physician",
  whop: "marketplace|creator|Tether|Stripe",
  starcloud: "orbit|space|data center",
  "spring-health": "mental health|therapy|Alma|benefits",
  "phenom-people": "HR|hiring|talent",
  "ro-health": "telehealth|GLP-1|weight|Wegovy|Zepbound|Reitano",
  hermeus: "hypersonic|aircraft|Quarterhorse|jet",
  "impulse-space": "Mueller|orbit|spacecraft|satellite|Helios",
  "form-energy": "battery|iron-air|storage|grid",
  "path-robotics": "weld|robot",
  "carbon-robotics": "laser|weed|farm|robot",
};
// For these even a BUSINESS word proves nothing ("Rating Upgrade", "IPO Fever"): context words only.
const CONTEXT_ONLY = new Set([
  "upgrade", "fever", "alchemy", "greenlight", "plenty", "deel",
  "harvey", "chaos-industries", "atoms", "instinct", "prometheus", "icon", "bolt", "notion", "foundation", "armada", "republic", "arc", "blacksmith",
  "humanoid", "rainmaker", "toss", "plata", "dexterity", "simile", "nominal", "quince", "carta", "sunday-robotics", "apex-space", "sesame-ai", "podium",
  "flex", "branch", "affinity", "honeycomb", "lucid", "viz", "writer", "sigma", "calm", "kin", "pave", "outreach", "seismic",
  "ledger", "deputy", "handshake", "fetch-rewards", "tonal", "mainspring", "gametime", "ro-health", "incode", "phenom-people",
]);
const BUSINESS =
  "raises?|raised|raising|funding|valuation|valued at|startup|fintech|unicorn|IPO|Series [A-H]|investors?|acquires?|acquisition|tender offer|secondary|pre-IPO|co-?founder|venture";
const NOT_THE_COMPANY: Record<string, RegExp> = {
  "scale-ai": /\b(to|can|and|helps?|companies|you) scale AI\b|\bscale AI (growth|cloud|adoption|agents|infrastructure|deployments?|workloads)/i,
  stripe: /Red Stripe|stripes\b/i,
  whoop: /whoop,? whoop|whoop[- ]?(ass|ing|s\b)|to whoop/i,
  "together-ai": /\btogether (AI|ai)\b/,
  fever: /\b(IPO|AI|Anthropic|OpenAI|SpaceX|crypto|gold) fever|fever (fuels|lifts|sends|pitch|dream)|Indiana|WNBA|Caitlin|Lassa|dengue|valley fever|yellow fever|swine|Blue Dot/i,
  harness: /racing|horse|obituar|agent harness|harness(es)? (the|for|developer)/i,
  ramp: /off-ramp|on-ramp|boat ramp|highway|interstate|I-\d|closure|flyover|ramp(s|ed)? up/i,
  kraken: /Seattle|NHL|hockey|goalie|Octopus|energy accounts|rum\b/i,
  cohere: /Cohere (Beauty|Health|Technologies)/i,
  sierra: /Sierra (Signorelli|Pacific|Mojada|Nevada|Leone|Club|Space|Madre|Wireless|Vista|Metals)|(High|Grand) Sierra/i,
  mercury: /Mercury (Computing|Prize|Systems|Insurance|Marine|News|General)|Phoenix|Freddie|WNBA|poisoning|thermometer|retrograde|planet/i,
  crusoe: /Robinson/i,
  hadrian: /Hadrian['’]s|emperor|Roman/i,
  lambda: /AWS Lambda|IntelliNews|Lambda (Studios|Chi|Legal|function|School)/i,
  cognition: /Cognition (Therapeutics|Kit)|(language|memory|research|social|spatial|animal)\b.*\bcognition/i,
  lucid: /Lucid (Motors|Air|Gravity|Group|Group's)|\bLCID\b|\bEVs?\b/,
  ledger: /General Ledger|Public Ledger|Ledger-Enquirer|Star-Ledger|XRP Ledger/i,
  seismic: /earthquake|seismic (activity|survey|shift|data|retrofit)/i,
  radiant: /Prime Radiant|Radiant (Logistics|Opto|Capital)/i,
  "1x": /1xBet|\b1X2/i,
  epirus: /Greece|Greek/i,
  dragos: /Dragoș|Dragos [A-Z][a-z]+(escu|eanu|u)\b/,
  alchemy: /Alchemy (Pay|Stars)/i,
  "varda-space-industries": /Agn[eè]s/i,
  saronic: /Saronic Gulf|Athens|island/i,
  motive: /motive for|murder|shooting|Motive (Partners|Capital)/i,
};
// Company-profile and quote pages that Google News lists as if they were articles.
export const NOT_AN_ARTICLE =
  /company profile|obituary|funding rounds & list of investors|valuation, history & news|IPO timeline and financing|stock price|\| current price|browse companies|how to (buy|invest)|privacy (policy|notice)|terms of (service|use)|\bjobs?\b at|careers|LinkedIn Jobs|hiring now|pre-IPO perps|price data$|page \d+ of \d+/i;

export const newsNameFor = (id: string, name: string) => NEWS_NAMES[id] ?? name;

/** True when the headline is about this company rather than something else with the same name. */
export function isAboutCompany(title: string, id: string, name: string): boolean {
  const context = AMBIGUOUS[id];
  const newsName = escapeRegex(newsNameFor(id, name));
  if (!new RegExp(`(?<![\\w-])${newsName}(?![\\w-])`, context ? "" : "i").test(title)) return false;
  if (NOT_THE_COMPANY[id]?.test(title) || NOT_AN_ARTICLE.test(title)) return false;
  // Case-sensitive for the short all-caps ones (AI, HR, OT), which otherwise match inside words.
  return !context || new RegExp(`\\b(${context})`).test(title) || (!CONTEXT_ONLY.has(id) && new RegExp(`\\b(${BUSINESS})\\b`, "i").test(title));
}

export const parser = new Parser<object, { source?: string | { _?: string } }>({ customFields: { item: ["source"] } });

/** `keepSeconds`: reuse an earlier answer that recent. Refusals (429) are never kept, so an old answer outlives them. */
export async function search(query: string, keepSeconds = 0): Promise<Article[]> {
  const url = new URL("https://news.google.com/rss/search");
  url.search = new URLSearchParams({ q: query, hl: "en-US", gl: "US", ceid: "US:en" }).toString();
  const res = await fetch(url, { ...(keepSeconds > 0 ? { next: { revalidate: keepSeconds } } : { cache: "no-store" as const }), headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Google News responded ${res.status}`);
  const { items } = await parser.parseString(await res.text());
  return items.flatMap((item) => {
    if (!item.title || !item.link || !item.isoDate) return [];
    const source = (typeof item.source === "string" ? item.source : item.source?._)?.trim() ?? "Google News";
    const suffix = ` - ${source}`;
    const title = item.title.endsWith(suffix) ? item.title.slice(0, -suffix.length) : item.title;
    return [toArticle({ title, url: item.link, sourceName: source, publishedAt: item.isoDate })];
  });
}

const sites = (list: string[]) => `(${list.map((s) => `site:${s}`).join(" OR ")})`;

/** Newest articles for a company. `complete` is false when a search failed, so callers can retry sooner. */
export async function fetchLiveCompanyNews(id: string, name: string, stored: Article[]): Promise<{ articles: Article[]; complete: boolean }> {
  const newsName = newsNameFor(id, name);
  const context = AMBIGUOUS[id];
  const base = context
    ? `"${newsName}" (${[...context.split("|"), "funding", "valuation", "startup"].map((t) => (t.includes(" ") ? `"${t}"` : t)).join(" OR ")})`
    : `"${newsName}"`;
  const results = await Promise.allSettled([
    search(`${base} when:14d`),
    search(`${base} ${sites(OUTLETS)} when:90d`),
    search(`${base} ${sites(SOCIAL)} when:14d`),
  ]);
  const found = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  for (const r of results) if (r.status === "rejected") console.warn(`[live-news] ${id}:`, (r.reason as Error).message);

  // The company's own site rarely names itself in a headline ("Introducing The Loop"), so its
  // posts count on source alone; four words or more skips bare product and legal pages.
  const ownPost = (a: Article) =>
    [newsName, `${newsName} Newsroom`, name].includes(a.sourceName) && a.title.split(/\s+/).length >= 4 && !NOT_AN_ARTICLE.test(a.title);
  const relevant = [...found, ...stored].filter((a) => ownPost(a) || isAboutCompany(a.title, id, name));
  const isSocial = (a: Article) => SOCIAL_SOURCE.test(a.sourceName);
  const social = mergeNewest(MAX_SOCIAL, relevant.filter((a) => isSocial(a) && a.title.split(/\s+/).length >= 6 && isAboutCompany(a.title.slice(0, SOCIAL_LEAD), id, name)));
  return {
    articles: mergeNewest(MAX_ARTICLES, relevant.filter((a) => !isSocial(a)), social),
    complete: results.every((r) => r.status === "fulfilled"),
  };
}
