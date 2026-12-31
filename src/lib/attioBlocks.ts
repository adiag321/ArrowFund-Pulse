// Reads supply blocks live from Attio (server only: uses ATTIO_API_KEY). Nothing is written to
// Attio, to data/*.json or to Vercel Blob, so block details never end up in the repo.
//
// INTERNAL DATA: names, terms and deal notes. /api/blocks/[companyId] has no sign-in, so setting
// ATTIO_API_KEY on a deployment makes these details readable by anyone who can open that deployment.

import { namesFor, queryAll, refs, text } from "@/lib/attio";
import { companies } from "@/lib/companies";
import { estimatePps, extractPps, extractValuation } from "@/lib/blockPricing";
import { getClarityCompany } from "@/lib/clarity";
import { formatCompactUsd, formatDate } from "@/lib/pricing";
import type { Block, BlockContact } from "@/types/block";

const CACHE_MS = 5 * 60 * 1000;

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
    const { pps, needsCheck } = extractPps(terms, name);
    const valuationUsd = extractValuation(terms, name);
    const estimate =
      pps === null && valuationUsd !== null
        ? estimatePps(valuationUsd, getClarityCompany(siteId)?.fundingRounds ?? [], r.created_at)
        : null;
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
      pps: pps ?? estimate?.pps ?? null,
      ppsBasis: estimate
        ? `Estimated from the valuation, using about ${Math.round(estimate.shares / 1e6).toLocaleString("en-US")}M shares ` +
          `(${estimate.round.roundType ?? "round"}, ${formatDate(estimate.round.date!)}: ` +
          `${formatCompactUsd(estimate.round.valuationUsd!)} at $${estimate.round.pricePerShareUsd!.toFixed(2)})`
        : null,
      valuationUsd,
      priceNeedsCheck: needsCheck,
      terms,
      overview: text(r, "overview"),
      statusUpdate: text(r, "status_update"),
      source: text(r, "source"),
      externalOwner: text(r, "external_owner"),
      attioUrl: r.web_url ?? null,
    };
    bySite.set(siteId, [...(bySite.get(siteId) ?? []), block]);
  }
  for (const blocks of bySite.values()) estimateFromPeers(blocks);
  return bySite;
}

// Companies with no priced round on file: use the median share count implied by their other
// blocks that state both a price and a valuation.
function estimateFromPeers(blocks: Block[]) {
  const shares = blocks
    .filter((b) => b.pps !== null && b.ppsBasis === null && b.valuationUsd !== null)
    .map((b) => b.valuationUsd! / b.pps!)
    .sort((x, y) => x - y);
  if (shares.length === 0) return;
  const median = shares[Math.floor((shares.length - 1) / 2)];
  for (const b of blocks) {
    if (b.pps !== null || b.valuationUsd === null) continue;
    b.pps = Math.round((b.valuationUsd / median) * 100) / 100;
    b.ppsBasis =
      `Estimated from the valuation, using about ${Math.round(median / 1e6).toLocaleString("en-US")}M shares ` +
      `(from ${shares.length} other ${shares.length === 1 ? "block" : "blocks"} stating both price and valuation)`;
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
