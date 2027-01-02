// The Deal Desk tab: every Attio block scored (src/lib/blockScore.ts) against the market price and the buyers logged for
// that company. Read-only. INTERNAL DATA, no sign-in: switched off together with the Investors tab.
import { namesFor, queryAll, refs, text } from "@/lib/attio";
import { getAllBlocks, OFF_SITE, siteIdFor } from "@/lib/attioBlocks";
import { groupDuplicates, leadOf, loadTeam, maybeSame } from "@/lib/blockDuplicates";
import { costOf, lastActivity, readFees, RECENT_DAYS, scoreBlock } from "@/lib/blockScore";
import { getClarityCompany } from "@/lib/clarity";
import { marketPriceOf, OUR_SHEET } from "@/lib/marketPrice";
import { companies } from "@/lib/companies";
import type { Block } from "@/types/block";
import { formatCompactUsd } from "@/lib/pricing";
import type { ClarityCompany, ClarityFundingRound } from "@/types/clarity";
import type { DealDeskData, DeskBlock, DeskBuyer, DeskRound, MarketPrice, PriceCall, PriceCheck } from "@/types/dealDesk";
import checks from "../../data/price-checks.json";

const DAY = 86_400_000;
const BUYER_DAYS = 90; // an interest untouched for longer still counts, but for less
const ROUND_DAYS = 120; // an older round says little about the price today
const REPORTED_DAYS = 90; // a round still not closed after this is no longer news
const UNCLEAR_GAP = 2; // the highest site asks more than this many times the lowest: nobody knows the price
const MAX_ROUND_GAP = 4; // further from the round than this, the share counts differ (split), so it is no comparison
const ACTIVE = new Set(["Engaged", "Memo Sent", "Materials Sent", "Diligence", "Subscription In Progress"]);

async function loadBuyers(now: number, isTeam: (name: string) => boolean): Promise<Map<string, DeskBuyer[]>> {
  const interests = await queryAll("interests");
  const names = await namesFor("companies", new Set(interests.flatMap((i) => refs(i, "asset"))));
  const byCompany = new Map<string, DeskBuyer[]>();
  for (const i of interests) {
    const status = i.values.status?.[0]?.status?.title ?? null;
    if (status?.startsWith("Closed")) continue;
    const name = text(i, "name") ?? "Unnamed interest";
    if (isTeam(name) && !name.split(/\s[-–—]\s/)[0].includes("(")) continue; // our own people are not buyers, unless a buyer is named: "Ann (family office) - ..."
    const moved = [i.created_at, i.values.status?.[0]?.active_from].filter((d): d is string => !!d).sort().at(-1)!;
    const lastAt = lastActivity(moved, [text(i, "overview"), text(i, "status_update"), text(i, "required_terms")], now);
    const size = Number(i.values.allocation_size?.[0]?.currency_value ?? NaN);
    const buyer: DeskBuyer = {
      name,
      status,
      active: ACTIVE.has(status ?? ""),
      recent: now - Date.parse(lastAt) <= BUYER_DAYS * DAY,
      lastAt,
      sizeUsd: Number.isFinite(size) ? size : null,
      terms: text(i, "required_terms"),
      url: i.web_url ?? null,
    };
    for (const id of refs(i, "asset")) {
      const company = names.get(id);
      if (!company) continue;
      const key = siteIdFor(company) ?? `${OFF_SITE}${company}`;
      byCompany.set(key, [...(byCompany.get(key) ?? []), buyer]);
    }
  }
  for (const [key, list] of byCompany) {
    list.sort((a, b) => Number(b.recent) - Number(a.recent) || Number(b.active) - Number(a.active) || b.lastAt.localeCompare(a.lastAt));
    // The same buyer logged twice counts once, at their newest.
    const seen = new Set<string>();
    byCompany.set(
      key,
      list.filter((b) => {
        const who = leadOf(b.name);
        if (isTeam(b.name) || /unnamed|^$/.test(who)) return true;
        return !seen.has(who) && seen.add(who);
      })
    );
  }
  return byCompany;
}

/** A price that halves or doubles in one week is usually a stock split: older block prices then can't be compared. */
function jumpedSince(company: ClarityCompany | undefined, date: string): boolean {
  const history = company?.priceHistory ?? [];
  return history.some((p, n) => n > 0 && p.date > date.slice(0, 10) && (p.price > history[n - 1].price * 2 || p.price < history[n - 1].price / 2));
}

/** The last time investors bought shares at a known price: loans and grants are not rounds, and a round without any figure can't be compared. */
function lastPricedRound(company: ClarityCompany | undefined): DeskRound | null {
  const priced = (company?.fundingRounds ?? []).filter((r) => r.date && (r.valuationUsd || r.pricePerShareUsd) && !/debt|loan|grant|convertible|facility/i.test(r.roundType ?? ""));
  // Two on the same day: the one with a share price, else the higher valuation (the other is usually a part of it).
  const last = priced.sort((a, b) => b.date!.localeCompare(a.date!) || Number(!!b.pricePerShareUsd) - Number(!!a.pricePerShareUsd) || (b.valuationUsd ?? 0) - (a.valuationUsd ?? 0))[0];
  if (!last) return null;
  // The sheet warns that this price has another share basis: then only the valuation counts.
  const stated = last.date === company!.lastRoundDate && company!.lastRoundPpsUnsure ? null : last.pricePerShareUsd;
  const shares = company!.impliedShares ?? sharesAt(priced, last.date!);
  const worked = stated === null && last.valuationUsd && shares ? last.valuationUsd / shares : null;
  return { label: last.roundType ?? "Last round", date: last.date, valuationUsd: last.valuationUsd, pps: stated ?? worked, estimated: worked !== null, reported: false, url: last.sourceUrl ?? null };
}

/** Share count from the newest round stating both figures, when it is at most a year older. */
function sharesAt(rounds: ClarityFundingRound[], date: string): number | null {
  const both = rounds.find((r) => r.valuationUsd && r.pricePerShareUsd);
  return both && Date.parse(date) - Date.parse(both.date!) <= 365 * DAY ? both.valuationUsd! / both.pricePerShareUsd! : null;
}

/** The newest round: one in the press that has not closed yet, when it is recent, else the last one that did. */
function newestRound(id: string, company: ClarityCompany | undefined, now: number): DeskRound | null {
  const closed = lastPricedRound(company);
  const talk = (checks.reported as Record<string, { label: string; date: string; valuationUsd: number; url: string }>)[id];
  if (!talk || now - Date.parse(talk.date) > REPORTED_DAYS * DAY || (closed?.date && closed.date >= talk.date)) return closed;
  const shares = company?.impliedShares ?? sharesAt([...(company?.fundingRounds ?? [])].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")), talk.date);
  return { ...talk, pps: shares ? talk.valuationUsd / shares : null, estimated: shares !== null, reported: true };
}

/** Against the newest round: valuation with valuation when both are known, else the discount the notes state, else the share prices. */
function againstRound(block: Block, costPps: number | null, round: DeskRound | null): { diff: number; stated: boolean } | null {
  const fees = costPps !== null && block.pps ? costPps / block.pps : 1;
  if (block.valuationUsd !== null && round?.valuationUsd) return { diff: (block.valuationUsd / round.valuationUsd) * fees - 1, stated: false };
  if (block.valuationUsd !== null && block.primaryUsd) return { diff: (block.valuationUsd / block.primaryUsd) * fees - 1, stated: true };
  if (block.toRound != null) return { diff: (1 + block.toRound) * fees - 1, stated: !round };
  const ratio = costPps !== null && round?.pps ? costPps / round.pps : null;
  return ratio !== null && ratio <= MAX_ROUND_GAP && ratio >= 1 / MAX_ROUND_GAP ? { diff: ratio - 1, stated: false } : null;
}

/** Lowest and highest site, when they are too far apart to call anything the market price. */
function rangeOf(market: MarketPrice): { low: number; high: number } | null {
  const prices = market.sources.map((s) => s.price);
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  return prices.length > 1 && (market.unsure || high > UNCLEAR_GAP * low) ? { low, high } : null;
}
const costText = (b: Block) => `${b.name}\n${b.terms ?? ""}`;
const costWithFees = (b: Block) => (b.pps === null ? null : costOf(b.pps, costText(b), readFees(costText(b))?.upfront ?? 0).cost);

/** The price in one sentence, with every price it was held against. */
function checkPrice(block: Block, costPps: number | null, market: MarketPrice | null, round: DeskRound | null, vsRound: { diff: number; stated: boolean } | null, { call, vsMarket, marketRange }: { call: PriceCall; vsMarket: number | null; marketRange: { low: number; high: number } | null }, roundCounts: boolean): PriceCheck | null {
  if (block.pps === null && block.valuationUsd === null) return null;
  const refs: PriceCheck["refs"] = (market?.sources ?? []).map((s) => ({ name: s.name, what: `$${s.price.toFixed(2)}`, diff: costPps === null ? null : costPps / s.price - 1, url: s.url, date: s.date }));
  if (round)
    refs.push({
      name: round.reported ? `${round.label} (reported, not closed)` : round.label,
      what: [round.valuationUsd && formatCompactUsd(round.valuationUsd), round.pps && `${round.estimated ? "~" : ""}$${round.pps.toFixed(2)}`].filter(Boolean).join(" · "),
      diff: vsRound && !vsRound.stated ? vsRound.diff : null,
      url: round.url,
      date: round.date,
    });
  if (block.primaryUsd) refs.push({ name: "Round price in the notes", what: formatCompactUsd(block.primaryUsd), diff: block.valuationUsd === null ? null : block.valuationUsd / block.primaryUsd - 1, url: null, date: null });
  else if (block.toRound) refs.push({ name: "Stated in the notes", what: `${Math.round(Math.abs(block.toRound) * 100)}% ${block.toRound < 0 ? "below" : "above"} the round`, diff: block.toRound, url: null, date: null });
  const only = vsMarket !== null && !roundCounts ? " There is no recent round to compare with." : vsMarket === null && roundCounts ? " There is no market price to compare with." : "";
  const both = only ? (vsMarket !== null ? "the market price" : "the newest round") : "both the market price and the newest round";
  const verdict =
    marketRange ? `Price unclear: sites say $${marketRange.low.toFixed(2)} to $${marketRange.high.toFixed(2)}`
    : call === "good" ? `Good price: at or below ${both}.${only}`
    : call === "close" ? `Close to the going price: no more than 15% above ${both}.${only}`
    : call === "expensive" ? `Too expensive: well above ${both}.${only}`
    : call === "check" ? "Check the price first: see why below"
    : "Nothing recent to compare it with";
  return { verdict, refs };
}

/** Not kept here: the blocks are (one minute, attioBlocks.ts) and so is the answer (one minute, the API route). */
export async function getDealDesk(): Promise<DealDeskData> {
  const now = Date.now();
  const isTeam = await loadTeam();
  const [all, buyers] = await Promise.all([getAllBlocks(), loadBuyers(now, isTeam)]);
  const site = new Map(companies.map((c) => [c.id, c]));
  const blocks: DeskBlock[] = [];
  const used: Record<string, DeskBuyer[]> = {};
  const markets: Record<string, MarketPrice> = {};
  const rounds: DealDeskData["rounds"] = {};
  const sectors: Record<string, string> = {};
  for (const [key, list] of all) {
    const page = site.get(key);
    const company = page ? getClarityCompany(key) : undefined;
    const wanted = buyers.get(key) ?? [];
    const market = page ? marketPriceOf(key, company, now) : null;
    const marketPps = market?.price ?? null;
    const marketRange = market ? rangeOf(market) : null;
    const seen = new Map<string, string>();
    const activity = (b: Block) => lastActivity(b.date, [b.overview, b.statusUpdate, b.terms], now);
    const groups = groupDuplicates([...list].sort((a, b) => b.date.localeCompare(a.date)), isTeam);
    const live = groups.map((g) => ({ ...g, activeAt: [g.block, ...g.others].map(activity).sort().at(-1)! })).filter((g) => now - Date.parse(g.activeAt) <= RECENT_DAYS * DAY);
    if (live.length && wanted.length) used[key] = wanted;
    if (live.length && page) sectors[key] = page.sector;
    if (live.length && market) markets[key] = market;
    const round = page?.publicListing ? null : newestRound(key, company, now);
    const roundIsNew = !!round?.date && now - Date.parse(round.date) <= ROUND_DAYS * DAY;
    if (live.length && round) rounds[key] = round;
    for (const { block, others, activeAt } of live) {
      const same = block.pps !== null && block.sizeUsd !== null ? `${block.pps.toFixed(0)}|${block.sizeUsd}` : null;
      const twin = same ? seen.get(same) : undefined;
      if (same && !twin) seen.set(same, block.name);
      const fromTeam = isTeam(block.name);
      const cost = costWithFees(block);
      const vsRound = page?.publicListing ? null : againstRound(block, cost, round);
      const roundCounts = !!vsRound && (roundIsNew || vsRound.stated || (block.toRound != null && !round?.valuationUsd));
      const result = scoreBlock({
        block,
        activeAt,
        marketPps,
        marketNote: jumpedSince(company, block.date) ? "The market price more than halved or doubled in one week since this block was added, maybe a stock split. Compare by hand." : null,
        marketRange,
        oneSource: market?.sources.length === 1 && market.sources[0].name !== OUR_SHEET,
        round: vsRound && roundCounts ? { ...vsRound, closed: !!round && !round.reported && !vsRound.stated } : null,
        listed: !!page?.publicListing,
        buyers: wanted,
        fromTeam,
        now,
      });
      const maybe = fromTeam ? maybeSame(block, live.map((g) => g.block), isTeam) : [];
      if (maybe.length) result.checks.push(`Posted by our own team. It may be the same block as ${maybe.slice(0, 3).map((b) => `"${b.name}"`).join(" or ")}.`);
      const ended = others.find((b) => b.status && b.status !== "Available");
      if (ended) result.checks.push(`Another record of this block is marked ${ended.status}: "${ended.name}".`);
      if (twin) result.checks.push(`Same price and size as "${twin}", so it may be the same block.`);
      blocks.push({
        ...result,
        id: block.id,
        name: block.name,
        companyKey: key,
        companyName: page?.name ?? key.slice(OFF_SITE.length),
        companyId: page ? key : null,
        pps: block.pps,
        ppsBasis: block.ppsBasis,
        marketPps,
        vsRound: vsRound?.diff ?? null,
        roundCounts,
        priceCheck: page?.publicListing ? null : checkPrice(block, cost, market, round, vsRound, result, roundCounts),
        offer: null,
        sizeUsd: block.sizeUsd,
        valuationUsd: block.valuationUsd,
        contacts: block.contacts.map((c) => `${c.name} (${c.role})`),
        alsoListed: others.map((b) => b.name),
        addedAt: block.date,
        activeAt,
        terms: block.terms,
        attioUrl: block.attioUrl,
      });
    }
  }
  blocks.sort((a, b) => b.score - a.score || b.activeAt.localeCompare(a.activeAt));
  // Several sellers of one company: who is cheapest, and which one to go for (the best score among those worth it, not just the lowest price).
  for (const key of new Set(blocks.map((b) => b.companyKey))) {
    const rivals = blocks.filter((b) => b.companyKey === key && b.group !== "closed" && b.costPps !== null);
    if (rivals.length < 2) continue;
    const lowest = Math.min(...rivals.map((b) => b.costPps!));
    rivals.sort((a, b) => b.score - a.score || a.costPps! - b.costPps!);
    const best = rivals.find((b) => b.group === "priority") ?? rivals.find((b) => b.group === "consider");
    for (const b of rivals) b.offer = { rank: 1 + rivals.filter((o) => o.costPps! < b.costPps! - 0.005).length, of: rivals.length, overCheapest: b.costPps! / lowest - 1, best: b === best };
  }
  const counts: DealDeskData["counts"] = {};
  for (const [key, list] of buyers) counts[key] = { blocks: 0, buyers: list.length };
  for (const b of blocks) if (b.group !== "closed") (counts[b.companyKey] ??= { blocks: 0, buyers: 0 }).blocks++;
  return { configured: true, blocks, market: markets, rounds, sectors, buyers: used, counts };
}
