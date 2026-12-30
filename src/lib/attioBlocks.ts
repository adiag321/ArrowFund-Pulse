// Reads supply blocks live from Attio (server only: uses ATTIO_API_KEY). Nothing is written to
// Attio, to data/*.json or to Vercel Blob, so block details never end up in the repo.
//
// INTERNAL DATA: names, terms and deal notes. /api/blocks/[companyId] has no sign-in, so setting
// ATTIO_API_KEY on a deployment makes these details readable by anyone who can open that deployment.

import { companies } from "@/lib/companies";
import { estimatePps, extractPps, extractValuation } from "@/lib/blockPricing";
import { getClarityCompany } from "@/lib/clarity";
import { formatCompactUsd, formatDate } from "@/lib/pricing";
import type { Block, BlockContact } from "@/types/block";

const API = "https://api.attio.com/v2";
const PAGE_SIZE = 500;
const ID_CHUNK = 100;
const CACHE_MS = 5 * 60 * 1000;

type AttioValue = {
  value?: unknown;
  currency_value?: number | string;
  full_name?: string;
  status?: { title?: string };
  option?: { title?: string };
  target_record_id?: string;
};
type AttioRecord = {
  id: { record_id: string };
  created_at: string;
  web_url?: string;
  values: Record<string, AttioValue[] | undefined>;
};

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
};
const siteIdByName = new Map(companies.map((c) => [norm(c.name), c.id]));
const siteIdFor = (attioName: string) => ALIASES[norm(attioName)] ?? siteIdByName.get(norm(attioName)) ?? null;

export const isAttioConfigured = () => !!process.env.ATTIO_API_KEY?.trim();

async function query(object: string, body: object): Promise<AttioRecord[]> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/objects/${object}/records/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.ATTIO_API_KEY!.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Attio ${object} query failed: HTTP ${res.status}`);
    return ((await res.json()) as { data: AttioRecord[] }).data;
  }
}

async function queryAllBlocks(): Promise<AttioRecord[]> {
  const all: AttioRecord[] = [];
  for (;;) {
    const page = await query("blocks", {
      limit: PAGE_SIZE,
      offset: all.length,
      sorts: [{ attribute: "created_at", direction: "asc" }],
    });
    all.push(...page);
    if (page.length < PAGE_SIZE) return all;
  }
}

async function namesFor(object: "people" | "companies", ids: Set<string>): Promise<Map<string, string>> {
  const list = [...ids];
  const chunks = Array.from({ length: Math.ceil(list.length / ID_CHUNK) }, (_, i) =>
    list.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK)
  );
  const pages = await Promise.all(
    chunks.map((chunk) => query(object, { limit: ID_CHUNK, filter: { record_id: { $in: chunk } } }))
  );
  const names = new Map<string, string>();
  for (const r of pages.flat()) {
    const n = r.values.name?.[0];
    const name = n?.full_name ?? (typeof n?.value === "string" ? n.value : null);
    if (name) names.set(r.id.record_id, name);
  }
  return names;
}

const text = (r: AttioRecord, slug: string): string | null => {
  const v = r.values[slug]?.[0]?.value;
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
const refs = (r: AttioRecord, slug: string): string[] =>
  (r.values[slug] ?? []).flatMap((v) => (v.target_record_id ? [v.target_record_id] : []));

const PEOPLE_FIELDS = [
  ["seller_contact_link", "Seller"],
  ["intermediary_contact_link", "Intermediary"],
  ["intermediaries_2", "Intermediary"],
  ["referrals_source", "Referred by"],
] as const;

async function loadBlocks(): Promise<Map<string, Block[]>> {
  const records = await queryAllBlocks();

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
    const siteId = underlying ? siteIdFor(underlying) : null;
    if (!siteId) continue;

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

export async function getBlocksForCompany(companyId: string): Promise<Block[]> {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const entry = { at: Date.now(), data: loadBlocks() };
    cache = entry;
    entry.data.catch(() => {
      if (cache === entry) cache = null; // don't keep serving a failed load
    });
  }
  return (await cache.data).get(companyId) ?? [];
}
