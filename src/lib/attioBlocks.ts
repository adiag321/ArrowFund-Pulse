// Reads supply blocks live from Attio (server only: uses ATTIO_API_KEY). Nothing is written to
// Attio, to data/*.json or to Vercel Blob, so block details never end up in the repo.
//
// INTERNAL DATA: names, terms and deal notes. /api/blocks/[companyId] has no sign-in, so setting
// ATTIO_API_KEY on a deployment makes these details readable by anyone who can open that deployment.

import { namesFor, queryAll, refs, text } from "@/lib/attio";
import { companies } from "@/lib/companies";
import {
  estimatePps, extractPps, extractValuation, findRoundReference, ppsFromShareCount, priceAtOpenRound, resolveRound, sharesFromMarketPrice, statedPrimary,
} from "@/lib/blockPricing";
import { getClarityCompany } from "@/lib/clarity";
import { formatCompactUsd, formatDate } from "@/lib/pricing";
import type { Block, BlockContact } from "@/types/block";
import type { ClarityFundingRound } from "@/types/clarity";
import publicRounds from "../../data/public-rounds.json";

const CACHE_MS = 60 * 1000; // short, so a block deleted in Attio is gone within two minutes

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Attio company names that don't normalize to our company name.
const ALIASES: Record<string, string> = {
  figure: "figure-ai",
  zipline: "zipline-international",
  modallabs: "modal",
  higgsfield: "higgsfield-ai",
  cognitionai: "cognition",
  perplexityai: "perplexity",
  crusoeenergy: "crusoe",
  saronictechnologies: "saronic",
  kobold: "kobold-metals",
  positron: "positron-ai",
  apextechnology: "apex-space",
  bitwiseinvestments: "bitwise-asset-management",
  boundarystabilizationauthoritybsa: "boundary-stabilization-authority",
  brincdrones: "brinc",
  catonetwork: "cato-networks",
  chaos: "chaos-industries",
  colossallaboratoriesbiosciences: "colossal-biosciences",
  decagonai: "decagon",
  ehgroup: "eh-energy",
  erebor: "erebor-bank",
  falai: "fal",
  firestorm: "firestorm-labs",
  grafana: "grafana-labs",
  grayscale: "grayscale-investments",
  harbinger: "harbinger-motors",
  iconbuild: "icon",
  moonshot: "moonshot-ai",
  onodrim: "onodrim-industries",
  tevel: "tevel-aerobotics",
  upbitdunamu: "dunamu",
  warhounds: "warhound",
};
const siteIdByName = new Map(companies.map((c) => [norm(c.name), c.id]));
export const siteIdFor = (attioName: string) => ALIASES[norm(attioName)] ?? siteIdByName.get(norm(attioName)) ?? null;

const PEOPLE_FIELDS = [
  ["seller_contact_link", "Seller"],
  ["intermediary_contact_link", "Intermediary"],
  ["intermediaries_2", "Intermediary"],
  ["referrals_source", "Referred by"],
] as const;

/** Key prefix for blocks of companies that have no page here; the rest of the key is the Attio name. */
export const OFF_SITE = "attio:";

async function loadBlocks(): Promise<Map<string, Block[]>> {
  const records = await queryAll("blocks");

  const peopleIds = new Set<string>();
  const companyIds = new Set<string>();
  for (const r of records) {
    for (const [slug] of PEOPLE_FIELDS) refs(r, slug).forEach((id) => peopleIds.add(id));
    for (const slug of ["underlying_company", "intermediary_firm", "seller_fund_link"])
      refs(r, slug).forEach((id) => companyIds.add(id));
  }
  const [people, companyNames] = await Promise.all([namesFor("people", peopleIds), namesFor("companies", companyIds)]);

  const bySite = new Map<string, Block[]>();
  for (const r of records) {
    const underlying = companyNames.get(refs(r, "underlying_company")[0] ?? "");
    if (!underlying) continue;
    const siteId = siteIdFor(underlying) ?? `${OFF_SITE}${underlying}`;

    const contacts: BlockContact[] = [];
    for (const [slug, role] of PEOPLE_FIELDS) {
      for (const id of refs(r, slug)) {
        const name = people.get(id);
        if (name && !contacts.some((c) => c.name === name && c.role === role)) contacts.push({ role, name });
      }
    }
    const names = (slug: string) => refs(r, slug).flatMap((id) => companyNames.get(id) ?? []).join(", ") || null;
    const name = text(r, "block_name") ?? "Untitled block";
    const terms = text(r, "terms");
    const overview = text(r, "overview");
    const { pps, needsCheck } = extractPps(terms, name);
    const valuationUsd = extractValuation(terms, name, overview);
    const size = Number(r.values.block_size?.[0]?.currency_value ?? NaN);

    const block: Block = {
      id: r.id.record_id,
      name,
      date: r.created_at,
      status: r.values.status?.[0]?.status?.title ?? null,
      classification: r.values.deal_classification?.[0]?.option?.title ?? null,
      contacts,
      firm: names("intermediary_firm"),
      sellerFund: names("seller_fund_link"),
      sizeUsd: Number.isFinite(size) ? size : null,
      pps,
      ppsBasis: null,
      valuationUsd,
      priceNeedsCheck: needsCheck,
      terms,
      overview,
      statusUpdate: text(r, "status_update"),
      source: text(r, "source"),
      externalOwner: text(r, "external_owner"),
      attioUrl: r.web_url ?? null,
    };
    bySite.set(siteId, [...(bySite.get(siteId) ?? []), block]);
  }
  for (const [siteId, blocks] of bySite) estimatePrices(blocks, siteId);
  return bySite;
}

const cents = (n: number) => Math.round(n * 100) / 100;
const millions = (shares: number) => `about ${Math.max(1, Math.round(shares / 1e6)).toLocaleString("en-US")}M shares`;

/** Prices for the blocks that don't state one, worked out from what their notes do say: a valuation, a number of
 *  shares, or a round ("last round price", "same price as Series B", "37.5% below the last round"). `ppsBasis` says
 *  how. A block whose notes say nothing about price keeps pps null. */
function estimatePrices(blocks: Block[], siteId: string) {
  const company = getClarityCompany(siteId);
  // A listed company's rounds are kept apart. Their prices are left out: the IPO's is after the stock split, most blocks are before it.
  const listed = (publicRounds as Record<string, ClarityFundingRound[]>)[siteId]?.map((r) => ({ ...r, pricePerShareUsd: null }));
  const rounds = listed ?? company?.fundingRounds ?? [];
  // Median share count implied by the blocks that state both a price and a valuation.
  const stated = blocks
    .filter((b) => b.pps !== null && b.valuationUsd !== null)
    .map((b) => b.valuationUsd! / b.pps!)
    .sort((x, y) => x - y);
  const peers = stated.length > 0 ? stated[Math.floor((stated.length - 1) / 2)] : null;
  const market = sharesFromMarketPrice(company);

  const fromValuation = (valuationUsd: number, date: string): { pps: number; how: string } | null => {
    const priced = estimatePps(valuationUsd, rounds, date);
    // A newer round has issued shares since: the count behind today's price is closer, when a site gives it.
    const diluted = priced && company?.impliedShares && rounds.some((r) => r.date! > priced.round.date! && r.valuationUsd);
    if (priced && !diluted) {
      const { round, shares } = priced;
      return {
        pps: priced.pps,
        how:
          `${millions(shares)} (${round.roundType ?? "round"}, ${formatDate(round.date!)}: ` +
          `${formatCompactUsd(round.valuationUsd!)} at $${round.pricePerShareUsd!.toFixed(2)})`,
      };
    }
    if (peers && !diluted)
      return {
        pps: cents(valuationUsd / peers),
        how: `${millions(peers)} (from ${stated.length} other ${stated.length === 1 ? "block" : "blocks"} stating both price and valuation)`,
      };
    return market && { pps: cents(valuationUsd / market.shares), how: `${millions(market.shares)} (${market.how})` };
  };

  for (const b of blocks) {
    // "$55B + 20% premium": the premium is part of the price.
    const premium = b.valuationUsd !== null && `${b.terms ?? ""}\n${b.name}`.match(/\$\s*\d[\d.,]*\s*(?:bn?|billion)\s*\+\s*(\d+(?:\.\d+)?)\s*%\s*premium/i);
    if (premium) b.valuationUsd! *= 1 + Number(premium[1]) / 100;
    b.toRound = findRoundReference(b.terms, b.name, null)?.change ?? null;
    b.primaryUsd = statedPrimary(b.terms, b.name, b.valuationUsd);
    if (b.pps !== null) continue;
    const perShare = ppsFromShareCount(b.terms);
    if (perShare) {
      b.pps = perShare;
      b.ppsBasis = "Block size ÷ the number of shares in the terms";
      continue;
    }
    if (b.valuationUsd !== null) {
      const estimate = fromValuation(b.valuationUsd, b.date);
      if (estimate) {
        b.pps = estimate.pps;
        b.ppsBasis = `Estimated from the valuation, using ${estimate.how}`;
        continue;
      }
      const open = priceAtOpenRound(company, b.date);
      if (open) {
        b.pps = open.pps;
        b.ppsBasis = `The market price when the ${open.round.roundType ?? "latest"} round of ${formatDate(open.round.date!)} closed; its valuation was not published`;
      }
      continue;
    }

    const ref = findRoundReference(b.terms, b.name, b.overview);
    if (!ref) continue;
    const round = resolveRound(ref, rounds, b.date);
    const roundValuation = ref.valuationUsd ?? round?.valuationUsd ?? null;
    let base: { pps: number; how: string | null } | null = null;
    if (ref.valuationUsd === null && round?.pricePerShareUsd) base = { pps: round.pricePerShareUsd, how: null };
    else if (roundValuation !== null) base = fromValuation(roundValuation, b.date);
    if (!base) continue;

    let roundName: string;
    if (ref.valuationUsd !== null) roundName = `the ${ref.upcoming ? "upcoming" : "last"} round at ${formatCompactUsd(ref.valuationUsd)}`;
    else {
      const worth = round!.pricePerShareUsd ? `$${round!.pricePerShareUsd.toFixed(2)} per share` : `${formatCompactUsd(round!.valuationUsd!)} valuation`;
      roundName = `${round!.roundType ?? "the round"} of ${formatDate(round!.date!)} (${worth})`;
    }
    const wording = ref.wording.length > 110 ? `${ref.wording.slice(0, 110)}…` : ref.wording;
    const position = ref.change === 0 ? "priced at" : `${cents(Math.abs(ref.change) * 100)}% ${ref.change < 0 ? "below" : "above"}`;
    b.pps = cents(base.pps * (1 + ref.change));
    b.ppsBasis = `The notes say "${wording}": ${position} ${roundName}${base.how ? `, using ${base.how}` : ""}`;
  }
}

// One shared load for every company page, refreshed at most every 5 minutes.
let cache: { at: number; data: Promise<Map<string, Block[]>> } | null = null;

export { isAttioConfigured } from "@/lib/attio";

export async function getBlocksForCompany(companyId: string): Promise<Block[]> {
  return companyId.startsWith(OFF_SITE) ? [] : ((await getAllBlocks()).get(companyId) ?? []);
}

/** Blocks of every company, by our company id (or OFF_SITE + name). */
export async function getAllBlocks(): Promise<Map<string, Block[]>> {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const entry = { at: Date.now(), data: loadBlocks() };
    cache = entry;
    entry.data.catch(() => {
      if (cache === entry) cache = null; // don't keep serving a failed load
    });
  }
  return cache.data;
}
