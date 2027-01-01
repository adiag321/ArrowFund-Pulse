// The Deal Desk tab: every Attio block scored (src/lib/blockScore.ts) against the market price and the buyers logged for
// that company. Read-only. INTERNAL DATA, no sign-in: switched off together with the Investors tab.
import { namesFor, queryAll, refs, text } from "@/lib/attio";
import { getAllBlocks, OFF_SITE, siteIdFor } from "@/lib/attioBlocks";
import { groupDuplicates, leadOf, loadTeam, maybeSame } from "@/lib/blockDuplicates";
import { lastActivity, RECENT_DAYS, scoreBlock } from "@/lib/blockScore";
import { getClarityCompany } from "@/lib/clarity";
import { companies } from "@/lib/companies";
import type { Block } from "@/types/block";
import type { ClarityCompany } from "@/types/clarity";
import type { DealDeskData, DeskBlock, DeskBuyer } from "@/types/dealDesk";

const CACHE_MS = 5 * 60 * 1000;
const DAY = 86_400_000;
const BUYER_DAYS = 90; // an interest untouched for longer still counts, but for less
const MARKET_DAYS = 90; // an older market price is not used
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

async function load(): Promise<DealDeskData> {
  const now = Date.now();
  const isTeam = await loadTeam();
  const [all, buyers] = await Promise.all([getAllBlocks(), loadBuyers(now, isTeam)]);
  const site = new Map(companies.map((c) => [c.id, c]));
  const blocks: DeskBlock[] = [];
  const used: Record<string, DeskBuyer[]> = {};
  for (const [key, list] of all) {
    const page = site.get(key);
    const company = page ? getClarityCompany(key) : undefined;
    const wanted = buyers.get(key) ?? [];
    const pricedAt = company?.latestPpsUsd != null ? company.ppsAsOf : company?.lastRoundDate;
    const marketPps = pricedAt && now - Date.parse(pricedAt) <= MARKET_DAYS * DAY ? (company?.latestPpsUsd ?? company?.lastRoundPpsUsd ?? null) : null;
    const seen = new Map<string, string>();
    const activity = (b: Block) => lastActivity(b.date, [b.overview, b.statusUpdate, b.terms], now);
    const groups = groupDuplicates([...list].sort((a, b) => b.date.localeCompare(a.date)), isTeam);
    const live = groups.map((g) => ({ ...g, activeAt: [g.block, ...g.others].map(activity).sort().at(-1)! })).filter((g) => now - Date.parse(g.activeAt) <= RECENT_DAYS * DAY);
    if (live.length && wanted.length) used[key] = wanted;
    for (const { block, others, activeAt } of live) {
      const same = block.pps !== null && block.sizeUsd !== null ? `${block.pps.toFixed(0)}|${block.sizeUsd}` : null;
      const twin = same ? seen.get(same) : undefined;
      if (same && !twin) seen.set(same, block.name);
      const fromTeam = isTeam(block.name);
      const result = scoreBlock({
        block,
        activeAt,
        marketPps,
        marketNote: jumpedSince(company, block.date) ? "The market price more than halved or doubled in one week since this block was added, maybe a stock split. Compare by hand." : null,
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
  return { configured: true, blocks, buyers: used };
}

let cache: { at: number; data: Promise<DealDeskData> } | null = null;

export async function getDealDesk(): Promise<DealDeskData> {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const entry = { at: Date.now(), data: load() };
    cache = entry;
    entry.data.catch(() => {
      if (cache === entry) cache = null; // don't keep serving a failed load
    });
  }
  return cache.data;
}
