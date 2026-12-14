// Pushes verified LinkedIn profiles (data/linkedin-profiles.json) into the shared Notion
// "LinkedIn Outreach" database, which a Grok bot reads to schedule LinkedIn invites.
//
// Two sources of people, both from the Market Signal company pages:
//   - Institutional Holders: `profiles`, keyed "<name>|<firm>" (institutionalHolderPeople)
//   - SPV Related Persons:   `spvPeople`, keyed by personOrEntity as filed (spvRelatedPersons)
// `spvEntities` (LinkedIn company pages for LLCs/LPs/brokers) is website-only: connection invites
// can't go to a company page, so those never reach Notion.
//
// One Notion row per person: rows are matched by the normalized LinkedIn URL, never by name, because
// one person can be filed under several spellings ("DERMOT J. BOLGER" / "Dermot Bolger").
//   - URL not in Notion yet       → new row.
//   - URL already in Notion       → any new Company / Firm / Source values are appended to that row.
// Nothing is ever removed, and Person Name, Date Added and Status are never changed on existing rows,
// so whatever the manager or Grok sets in Notion stays as it was.
//
// Usage:   npm run sync:notion             (writes to Notion)
//          npm run sync:notion -- --dry-run (prints what would change, writes nothing)
// Env:     NOTION_API_KEY, NOTION_DATABASE_ID (from .env.local locally, repo secrets in CI)

import { config } from "dotenv";
import { Client } from "@notionhq/client";
import linkedinData from "../data/linkedin-profiles.json";
import companiesData from "../data/companies.json";
import companyDetailsData from "../data/company-details.json";
import type { CompanyDetail } from "../src/types/companyDetail";

config({ path: ".env.local", quiet: true });

const DRY_RUN = process.argv.includes("--dry-run");
const WRITE_DELAY_MS = 350; // Notion allows ~3 requests/second per integration
const FIRM_SEPARATOR = "; ";
const FIRM_MAX = 2000; // Notion rich_text limit
const FIRM_MORE = "…(more)"; // marks a Firm value that hit the limit; treated as complete

/** Fits a firm list into Notion's limit, cutting at a separator and marking it as truncated. */
function capFirmText(text: string): string {
  if (text.length <= FIRM_MAX) return text;
  const cut = text.slice(0, FIRM_MAX - FIRM_MORE.length - FIRM_SEPARATOR.length);
  return cut.slice(0, cut.lastIndexOf(FIRM_SEPARATOR)) + FIRM_SEPARATOR + FIRM_MORE;
}

// Notion column names: must match the database exactly.
const COL = {
  person: "Person Name",
  company: "Company",
  firm: "Firm",
  source: "Source",
  url: "LinkedIn URL",
  dateAdded: "Date Added",
} as const;

const SOURCE = { institutional: "Institutional Holder", spv: "SPV Related Person" } as const;

type Contact = { url: string; names: Set<string>; firms: Set<string>; companies: Set<string>; sources: Set<string> };
type ExistingRow = { pageId: string; companies: Set<string>; firmText: string; sources: Set<string> };

/** Canonical form of a LinkedIn profile URL, for duplicate checks. */
export function normalizeLinkedinUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    const path = decodeURIComponent(u.pathname).replace(/\/+$/, "").toLowerCase();
    return `https://www.linkedin.com${path}`;
  } catch {
    return raw.trim().toLowerCase().replace(/[?#].*$/, "").replace(/\/+$/, "");
  }
}

/** "DERMOT J. BOLGER" → "Dermot J. Bolger"; leaves mixed-case names ("Ronald Zazworsky, Jr.") alone. */
function displayName(raw: string): string {
  const name = raw.replace(/^\/s\/\s*/i, "").trim();
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s.'-])\p{L}/gu, (m) => m.toUpperCase());
}

/** Multi-select option names can't contain commas. */
const optionName = (s: string) => s.replace(/,/g, "").trim();

/** One Contact per distinct LinkedIn URL, merging every company/firm/source it appears under. */
function buildContacts(): Map<string, Contact> {
  const companyName = new Map(companiesData.map((c) => [c.id, c.name]));
  const details = companyDetailsData as Record<string, CompanyDetail>;

  // Institutional holders: "name|firm" → companies
  const institutional = new Map<string, Set<string>>();
  // SPV related persons: personOrEntity → { companies, spvNames }
  const spv = new Map<string, { companies: Set<string>; spvs: Set<string> }>();
  for (const [id, detail] of Object.entries(details)) {
    const co = companyName.get(id) ?? id;
    for (const p of detail.institutionalHolderPeople ?? []) {
      const key = `${p.name}|${p.firm}`;
      if (!institutional.has(key)) institutional.set(key, new Set());
      institutional.get(key)!.add(co);
    }
    for (const p of detail.spvRelatedPersons ?? []) {
      if (!spv.has(p.personOrEntity)) spv.set(p.personOrEntity, { companies: new Set(), spvs: new Set() });
      spv.get(p.personOrEntity)!.companies.add(co);
      spv.get(p.personOrEntity)!.spvs.add(p.spvName);
    }
  }

  const contacts = new Map<string, Contact>();
  const add = (rawUrl: string, name: string, firms: Iterable<string>, companies: Iterable<string>, source: string) => {
    const url = normalizeLinkedinUrl(rawUrl);
    const c = contacts.get(url) ?? { url, names: new Set(), firms: new Set(), companies: new Set(), sources: new Set() };
    c.names.add(name);
    for (const f of firms) if (f) c.firms.add(f);
    for (const co of companies) c.companies.add(co);
    c.sources.add(source);
    contacts.set(url, c);
  };

  for (const [key, url] of Object.entries(linkedinData.profiles as Record<string, string>)) {
    const [name, firm] = key.split("|");
    add(url, name, [firm], institutional.get(key) ?? [], SOURCE.institutional);
  }
  for (const [raw, url] of Object.entries(linkedinData.spvPeople as Record<string, string>)) {
    const ctx = spv.get(raw);
    if (!ctx) console.warn(`  ! spvPeople entry "${raw}" isn't in any company's spvRelatedPersons; skipped`);
    else add(url, displayName(raw), ctx.spvs, ctx.companies, SOURCE.spv);
  }
  return contacts;
}

async function resolveDataSourceId(notion: Client, databaseId: string): Promise<string> {
  try {
    const db = await notion.databases.retrieve({ database_id: databaseId });
    const id = "data_sources" in db ? db.data_sources[0]?.id : undefined;
    if (!id) throw new Error("database has no data source");
    return id;
  } catch (err) {
    throw new Error(
      `Could not open Notion database ${databaseId}: ${(err as Error).message}\n` +
        `Check that NOTION_DATABASE_ID is the database ID (the 32 characters before "?v=" in its link, ` +
        `not the view ID after it) and that the database is connected to the integration (••• → Connections).`
    );
  }
}

/** Creates the "Source" multi-select column on first run, so the database needs no manual setup. */
async function ensureSourceColumn(notion: Client, dataSourceId: string) {
  const ds = await notion.dataSources.retrieve({ data_source_id: dataSourceId });
  const existing = ds.properties[COL.source];
  if (existing && existing.type !== "multi_select")
    throw new Error(`Notion column "${COL.source}" exists but isn't a multi-select; rename or delete it.`);
  if (existing) return;
  console.log(`Creating "${COL.source}" column in Notion${DRY_RUN ? " (skipped: dry run)" : ""}`);
  if (DRY_RUN) return;
  await notion.dataSources.update({
    data_source_id: dataSourceId,
    properties: {
      [COL.source]: {
        multi_select: { options: [{ name: SOURCE.institutional, color: "blue" }, { name: SOURCE.spv, color: "purple" }] },
      },
    },
  });
}

async function fetchExistingRows(notion: Client, dataSourceId: string): Promise<Map<string, ExistingRow>> {
  const rows = new Map<string, ExistingRow>();
  let cursor: string | undefined;
  do {
    const res = await notion.dataSources.query({ data_source_id: dataSourceId, start_cursor: cursor, page_size: 100 });
    for (const page of res.results) {
      if (!("properties" in page)) continue;
      const p = page.properties;
      const urlProp = p[COL.url];
      if (urlProp?.type !== "url" || typeof urlProp.url !== "string") continue;
      const url = normalizeLinkedinUrl(urlProp.url);
      if (rows.has(url)) {
        console.warn(`  ! Notion already has two rows for ${url}; only the first is updated, nothing is deleted`);
        continue;
      }
      const multi = (name: string): Set<string> => {
        const prop = p[name];
        const values = prop?.type === "multi_select" && Array.isArray(prop.multi_select) ? prop.multi_select : [];
        return new Set(values.map((o) => o.name));
      };
      const firmProp = p[COL.firm];
      const firmText = firmProp?.type === "rich_text" ? firmProp.rich_text.map((t) => t.plain_text).join("") : "";
      rows.set(url, {
        pageId: page.id,
        companies: multi(COL.company),
        firmText: firmText.trim(),
        sources: multi(COL.source),
      });
    }
    cursor = res.has_more && typeof res.next_cursor === "string" ? res.next_cursor : undefined;
  } while (cursor);
  return rows;
}

const longest = (s: Set<string>) => [...s].sort((a, b) => b.length - a.length)[0] ?? "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sorted = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b));

function sharedProperties(companies: Set<string>, firmText: string, sources: Set<string>) {
  return {
    [COL.company]: { multi_select: sorted(companies).map((co) => ({ name: optionName(co) })) },
    [COL.firm]: { rich_text: [{ text: { content: capFirmText(firmText) } }] },
    [COL.source]: { multi_select: sorted(sources).map((s) => ({ name: s })) },
  };
}

async function main() {
  const apiKey = process.env.NOTION_API_KEY?.trim();
  const databaseId = process.env.NOTION_DATABASE_ID?.trim();
  if (!apiKey || !databaseId) throw new Error("NOTION_API_KEY and NOTION_DATABASE_ID must be set.");

  const notion = new Client({ auth: apiKey });
  const dataSourceId = await resolveDataSourceId(notion, databaseId);
  await ensureSourceColumn(notion, dataSourceId);
  const existing = await fetchExistingRows(notion, dataSourceId);
  const contacts = buildContacts();

  const toAdd: Contact[] = [];
  const toUpdate: { row: ExistingRow; contact: Contact; companies: Set<string>; newFirms: string[]; sources: Set<string> }[] = [];
  for (const c of contacts.values()) {
    const row = existing.get(c.url);
    if (!row) {
      toAdd.push(c);
      continue;
    }
    // Append-only merge: union of what Notion has and what the app has.
    const companies = new Set([...row.companies, ...[...c.companies].map(optionName)]);
    // Firm is free text (a firm name can itself contain "; "), so a firm counts as new only if
    // its exact text isn't already somewhere in the row's Firm value.
    // A Firm value that already hit Notion's length limit is left as it is.
    const newFirms = row.firmText.endsWith(FIRM_MORE) ? [] : [...c.firms].filter((f) => !row.firmText.includes(f));
    const sources = new Set([...row.sources, ...c.sources]);
    if (companies.size > row.companies.size || newFirms.length > 0 || sources.size > row.sources.size)
      toUpdate.push({ row, contact: c, companies, newFirms, sources });
  }

  console.log(
    `${contacts.size} LinkedIn people in the app · ${existing.size} rows in Notion · ` +
      `${toAdd.length} to add · ${toUpdate.length} to append to` +
      (DRY_RUN ? " (dry run, nothing written)" : "")
  );

  const today = new Date().toISOString().slice(0, 10);
  for (const c of toAdd) {
    const name = longest(c.names); // fullest spelling, e.g. "Alexander T. Norton" over "Alexander Norton"
    console.log(`  + ${name} [${sorted(c.sources).join(", ")}] → ${sorted(c.companies).join(", ") || "no company"}`);
    if (DRY_RUN) continue;
    await notion.pages.create({
      parent: { type: "data_source_id", data_source_id: dataSourceId },
      properties: {
        [COL.person]: { title: [{ text: { content: name } }] },
        [COL.url]: { url: c.url },
        [COL.dateAdded]: { date: { start: today } },
        ...sharedProperties(c.companies, [...c.firms].join(FIRM_SEPARATOR), c.sources),
      },
    });
    await sleep(WRITE_DELAY_MS);
  }

  for (const u of toUpdate) {
    const newCos = sorted(u.companies).filter((x) => !u.row.companies.has(x));
    const newSources = sorted(u.sources).filter((x) => !u.row.sources.has(x));
    const parts = [
      newCos.length && `company: ${newCos.join(", ")}`,
      newSources.length && `source: ${newSources.join(", ")}`,
      u.newFirms.length && `firm: ${u.newFirms.join(", ")}`,
    ].filter(Boolean);
    console.log(`  ~ ${longest(u.contact.names)} (+ ${parts.join(" · ")})`);
    if (DRY_RUN) continue;
    const firmText = [u.row.firmText, ...u.newFirms].filter(Boolean).join(FIRM_SEPARATOR);
    await notion.pages.update({ page_id: u.row.pageId, properties: sharedProperties(u.companies, firmText, u.sources) });
    await sleep(WRITE_DELAY_MS);
  }

  if (!DRY_RUN) console.log(`Done: added ${toAdd.length} row(s), appended to ${toUpdate.length} row(s).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
