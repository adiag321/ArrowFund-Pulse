// Turns a headline into a market signal, or nothing. Headline only, and only on explicit wording:
// a missed signal is better than a false one. Whether the headline is about the company at all is
// decided before this, by isAboutCompany (liveCompanyNews.ts).

import type { Signal, SignalType } from "@/types/signal";

// Commentary, guides, data pages, interviews and questions: they talk about an event, they don't report one.
const NOT_NEWS =
  /\?|^(reliving|remembering|lately|how|why|what|who|when|where|should|can|is|are|will|inside|meet|opinion|analysis|podcast|interview|watch|video|guide|review|best|top \d+)\b|\b(opinion|how to|explained|explainer|everything (you|we)|what to know|things to know|statistics|net worth|list of|funding rounds|competitors|alternatives|vs\.?|versus|predictions?|implied|odds|price target|buy (pre-ipo|shares|stock)|invest(ing)? in|investment options|timeline|history of|a look (at|back)|takeaways|lessons|roundup|recap|weekly|newsletter|here'?s|mansion|ETFs?|perpetuals?|perps?|(talent|customer|user) acquisition|makes (total )?sense|promo code|bonus|declined|tried to|haven[’']t|hasn[’']t|(stocks?|shares) (can|could|is|are|looks?|jumps?|falls?|drops?|slides?|soars?|up|down))\b|\b(CEO|CFO|founder)\b[^,;:]{0,30} on (?!track)|\b(CEO|CFO|founder|chief)\b[^;]{0,40}(\b(says|said|calls for|warns|thinks|believes|predicts)\b|:)/i;

// Lawyers looking for clients, not news about the company.
const LAWYER_AD = /\b(investors? (?:have|with|who)\b.*\b(?:opportunity|losses|lead)|shareholder alert|investor alert|lead plaintiff|law (?:firm|offices)|encourages? investors|deadline (?:alert|reminder))\b/i;

const MONEY = String.raw`[$€£][\d.,]+ ?(?:bn|b|billion|t|trillion|m|mn|million)?\+?`;
const OFFICER = String.raw`(?:CEO|CFO|COO|CTO|CRO|CMO|CPO|chief [a-z]+(?: [a-z]+)? officer|president|chair(?:man|woman)?|general counsel)`;
const rule = (...parts: string[]) => new RegExp(String.raw`(?<![\w-])(?:${parts.join("|")})(?!\w)`, "i");

// Buying shares, goods or a building is not buying a company.
const NOT_A_COMPANY = String.raw`(?! [^.;:]{0,40}\b(?:shares|(?<!-)stock|stake|tokens?|XRP|bitcoin|chips?|headquarters|building))`;

// Order matters: the first rule that matches names the signal.
const RULES: [SignalType, RegExp][] = [
  ["tender", rule("tender offer", "employee tender", "(?:employee |staff |fresh |secondary )?(?:share|stock) (?:sale|buyback)", "buyback", "secondary (?:sale|offering|transaction)", "(?:employees?|insiders?|staff) (?:to |can |will |could |may )?(?:sell|selling|cash out)")],
  ["bankruptcy", rule("bankruptcy", "bankrupt", "chapter (?:7|11)", "insolven(?:t|cy)", "receivership", "liquidat(?:es?|ed|ing|ion)", "winds? down", "winding down", "shutting down", "ceases? operations", "shuts down (?:operations|business|after)", "going out of business", "shutdown of its", "shuts? down its", "no longer (?:in business|operating)", "runs? out of (?:cash|money)")],
  ["sale", rule("(?:up )?for sale", "(?:explor\\w+|weigh\\w*|consider\\w*|seek\\w*|pursu\\w+|mull\\w*|plans?|in talks for) (?:an? |its |the |potential |possible )*(?:sale|buyer|strategic (?:options|alternatives|review))", "strategic (?:alternatives|review)", "talks to (?:sell itself|be (?:acquired|bought))", "looking for a buyer", "sell itself", "sells itself", "(?:takeover|buyout) (?:bid|offer|interest|talks)")],
  ["ipo", rule(
    "files? (?:confidentially |publicly )?(?:for|to) (?:an? )?(?:[$][^ ]+ )?(?:IPO|go public)", "(?:files?|filed|submits?|submitted|amends?) (?:a |its |an )?(?:confidential |draft |public )*(?:S-1|IPO|prospectus|registration)", "confidentially (?:files?|filed|submit\\w*)",
    "IPO (?:filing|pricing|roadshow|debut|plans?|date|launch)",
    "(?:prices?|priced|delays?|postpones?|shelves|pauses?|plans?|planning|prepares?|preparing|eyes?|eyeing|targets?|targeting|weighs?|considers?|hires?|taps?|picks?|launch\\w*|kicks? off|seeks?|sets?) [^.;:]{0,45}\\b(?:IPO|public (?:offering|listing|debut)|going public)",
    "(?:goes|going|to go) public", "direct listing", "(?:Nasdaq|NYSE) (?:debut|listing)")],
  ["ma", rule(`(?:acquires?|acquired|acquiring|acquisition|buys|to buy|bought)${NOT_A_COMPANY}`, "takeover", "merges? with", "merger", "talks to (?:buy|acquire|merge)")],
  ["funding", rule(
    `(?:rais(?:es?|ed|ing)|grabs?|clinch\\w*|nets?|lands?|secures?|closes?|nabs?|bags?|snags?|scores?|eyes?|seeks?) (?:an? |over |about |up to |more than |nearly |another |new |fresh |additional )*${MONEY}(?! [^.;:]{0,30}(?:XRP|contract|deal|order|award|fine|settlement))`,
    "(?:raises?|raised|raising|closes?|closed|secures?|secured|lands?|landed|prepar\\w+) [^.;:]{0,50}\\b(?:series [a-k]|seed|funding|round|financing|credit facility)",
    "talks (?:to raise|for [^.;:]{0,40}(?:round|funding|valuation))", "(?:announces|completes) [^.;:]{0,25}(?:series [a-k]|funding|investment round)",
    "valued at", `${MONEY} (?:post-money )?valuation`, "valuation (?:of|to|at|jumps?|climbs?|soars?|doubles?|triples?|rises?|surges?|falls?|drops?|cut|slashed)", "down round", "funding round")],
  ["leadership", rule(
    `(?:names?|named|appoints?|appointed|hires?|hired|taps?|tapped|poaches|promotes?|promoted) [^.;:]{0,60}\\b(?:${OFFICER}|board)`,
    `(?:${OFFICER}|co-?founder|founder|executive|exec) [^.;:]{0,40}\\b(?:steps? down|stepping down|resigns?|resigned|departs?|departing|leaves|leaving|exits?|out as|fired|ousted|replaced|retires?|sells? (?:shares|stock))`,
    "(?:steps? down|stepping down|resigns|ousted|departs|leaves) (?:as|from)", `joins? [^.;:]{0,40}\\b(?:as (?:its |the |an? )?(?:new )?${OFFICER}|board)`, `new ${OFFICER}`)],
  ["trouble", rule(
    "lay ?offs?", "lays? off", "laid off", "job cuts?", "cuts? (?:\\d[\\d,%]*|jobs|staff|workforce|its workforce)", "sues?", "sued", "suing", "lawsuits?", "class action", "probes?", "probed", "investigat(?:es?|ed|ion|ions|ing)", "subpoena\\w*", "fined", "settlement", "indicted", "charged with", "fraud(?! (?:prevention|detection|protection|risk|tools?|test))", "fraudulent", "accused of", "accuses?", "(?:was|is|were) (?:a )?fake", "forged", "raided", "whistleblower", "breach of contract", "defaults? on",
    "data breach", "hacked", "recalls?(?! (?:how|when|touring|being|his|her|their|the (?:time|day)))", "recalled", "banned", "antitrust")],
  ["deal", rule(
    "(?:wins?|won|awarded|lands?|secures?|signs?|signed|inks?|inked|strikes?|struck|bags?) [^.;:]{0,60}\\b(?:contract|deal|agreement|order|award|partnership)", "contract (?:win|award|worth)", `${MONEY} [^.;:]{0,30}\\b(?:contract|order)`,
    "partners? with", "partnering with", "teams? up with", "strategic partnership", "partnership with",
    "(?:FDA|FAA|FCC|CFTC|SEC) (?:approv\\w+|clear(?:s|ed|ance)|authori[sz]\\w+)", "(?:wins?|gets?|receives?|secures?) [^.;:]{0,30}(?:approval|clearance)")],
  // A plain product launch is not a signal; a change of business is.
  ["pivot", rule("rebrands?(?: (?:as|to))?", "pivots?(?: (?:to|from|into))?", "(?:shifts|pivots) (?:to|into|course)", "steps back from", "exits? (?:the )?[^.;:]{0,30}\b(?:market|business)")],
];
// Signals where the company may be named after the event ("lawsuit against Perplexity", "Salesforce acquires Cresta").
const NAMED_AFTER = new Set<SignalType>(["ma", "sale", "bankruptcy", "trouble", "deal", "tender"]);
const NEAR = 75; // characters between the company and the event

export function classifySignal(title: string): { type: SignalType; start: number; end: number } | null {
  if (NOT_NEWS.test(title) || LAWYER_AD.test(title)) return null;
  for (const [type, pattern] of RULES) {
    const m = pattern.exec(title);
    if (m) return { type, start: m.index, end: m.index + m[0].length };
  }
  return null;
}

/** Of the companies a headline names, the ones the event is about: the closest before it, or after it where that reads naturally. */
export function subjectsOf<T>(event: { type: SignalType; start: number; end: number }, title: string, named: { company: T; at: number; length: number }[]): T[] {
  // "Databricks raises $4B, Launchpoint lands $45M": what follows another company's verb is not about the first.
  const interrupted = (n: { at: number; length: number }) => /[;|]|, [A-Z][\w.]* (?:to|lands?|raises?|buys?|acquires?)\b/.test(title.slice(n.at + n.length, event.start));
  const before = named.filter((n) => n.at < event.start && event.start - (n.at + n.length) <= NEAR && !interrupted(n) && !/\b(former|ex)[ -]$/i.test(title.slice(0, n.at))).sort((a, b) => b.at - a.at)[0];
  const inside = named.filter((n) => n.at >= event.start && n.at < event.end);
  const after = named.filter((n) => n.at >= event.end && n.at - event.end <= NEAR).sort((a, b) => a.at - b.at)[0];
  const joins = event.type === "leadership" && /^joins?/i.test(title.slice(event.start));
  if (event.type === "ma") return [before, ...inside, after].flatMap((n) => (n ? [n.company] : []));
  if (before && !joins) return [before.company];
  if (inside.length > 0 && (joins || event.type !== "leadership")) return [inside[0].company];
  return after && NAMED_AFTER.has(event.type) ? [after.company] : [];
}

const COMMON = new Set("a an and as at by for from has have in into is it its of on or over says say said the to up with after amid new will report reports reportedly sources exclusive inc company startup ai acquires acquired acquire acquisition buys buy bought deal raises raised billion million valuation funding round lawsuit sues".split(" "));
const wordsOf = (title: string, company: string) => {
  const skip = new Set(company.toLowerCase().split(/\W+/));
  return new Set(title.toLowerCase().replace(/['’]s\b/g, "").split(/[^\p{L}\p{N}.$]+/u).filter((w) => w.length > 1 && !COMMON.has(w) && !skip.has(w)));
};
const amounts = (title: string) => (title.match(/[$€£][\d.,]*\d/g) ?? []).map((a) => a.replace(/,/g, "").replace(/\.0+$/, ""));

const DAY_MS = 24 * 60 * 60 * 1000;
// A company has one of these at a time, so reports days apart are the same one.
const ONE_AT_A_TIME = new Set<SignalType>(["tender", "sale", "bankruptcy", "funding", "leadership", "ipo"]);
const WEIGHT: Record<Signal["source"], number> = { sec: 3, court: 3, gov: 3, attio: 3, jobs: 3, company: 2, news: 1, social: 0 };

// Same company: by id, else by the name read from the headline ("" when none was found, so only the wording can match).
const keyOf = (s: Signal) => s.companyId ?? s.companyName.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** One entry per story: the best source leads (filing, then the company, then press), the rest are listed under it. */
export function groupStories(signals: Signal[]): Signal[] {
  const groups: { lead: Signal; members: Signal[] }[] = [];
  for (const s of [...signals].sort((a, b) => WEIGHT[b.source] - WEIGHT[a.source] || a.publishedAt.localeCompare(b.publishedAt))) {
    const words = wordsOf(s.title, s.companyName);
    const sums = amounts(s.title);
    const same = groups.find(({ members }) =>
      members.some((m) => {
        if (m.type !== s.type || keyOf(m) !== keyOf(s)) return false;
        if (m.source === "gov" && s.source === "gov") return m.title === s.title; // separate contracts
        const days = Math.abs(Date.parse(m.publishedAt) - Date.parse(s.publishedAt)) / DAY_MS;
        if (days <= 5 && keyOf(s) && ONE_AT_A_TIME.has(s.type)) return true;
        if (days <= 21 && sums.length > 0 && amounts(m.title).some((a) => sums.includes(a))) return true;
        if (days > 10) return false;
        const other = wordsOf(m.title, m.companyName);
        const shared = [...words].filter((w) => other.has(w)).length;
        const share = shared / Math.max(1, Math.min(words.size, other.size));
        return share >= 0.5 || (shared >= 2 && share >= 0.35);
      })
    );
    if (same) same.members.push(s);
    else groups.push({ lead: s, members: [s] });
  }
  return groups
    .map(({ lead, members }) => {
      const seen = new Set([lead.sourceName]);
      const others = members.filter((m) => !seen.has(m.sourceName) && seen.add(m.sourceName)).map((m) => ({ sourceName: m.sourceName, url: m.url }));
      return { ...lead, others };
    })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
