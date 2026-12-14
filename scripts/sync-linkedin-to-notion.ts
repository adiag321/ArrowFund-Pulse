// Pushes verified LinkedIn profiles (data/linkedin-profiles.json) into the shared Notion
// "LinkedIn Outreach" database, which a Grok bot reads to schedule LinkedIn invites.
//
// Add-only: a person whose LinkedIn URL is already in Notion is skipped, and existing rows are
// never edited or deleted, so Status (and anything else set in Notion) stays as it was.
// The duplicate check uses the normalized LinkedIn URL, not the name, because the same person can
// appear under two spellings ("Alexander Norton" / "Alexander T. Norton") with one profile.
//
// Usage:   npm run sync:notion             (writes to Notion)
//          npm run sync:notion -- --dry-run (prints what would be added, writes nothing)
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

// Notion column names: must match the database exactly.
const COL = {
  person: "Person Name",
  company: "Company",
  firm: "Firm",
  url: "LinkedIn URL",
  dateAdded: "Date Added",
} as const;

type Contact = { url: string; names: Set<string>; firms: Set<string>; companies: Set<string> };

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

/** One Contact per distinct LinkedIn URL, with every company whose decision-makers list them. */
function buildContacts(): Map<string, Contact> {
  const companyName = new Map(companiesData.map((c) => [c.id, c.name]));
  const companiesByPerson = new Map<string, Set<string>>(); // key: "name|firm", as in linkedin-profiles.json
  for (const [id, detail] of Object.entries(companyDetailsData as Record<string, CompanyDetail>)) {
    for (const p of detail.institutionalHolderPeople ?? []) {
      const key = `${p.name}|${p.firm}`;
      if (!companiesByPerson.has(key)) companiesByPerson.set(key, new Set());
      companiesByPerson.get(key)!.add(companyName.get(id) ?? id);
    }
  }

  const contacts = new Map<string, Contact>();
  for (const [key, rawUrl] of Object.entries(linkedinData.profiles as Record<string, string>)) {
    const [name, firm] = key.split("|");
    const url = normalizeLinkedinUrl(rawUrl);
    const c = contacts.get(url) ?? { url, names: new Set(), firms: new Set(), companies: new Set() };
    c.names.add(name);
    if (firm) c.firms.add(firm);
    for (const co of companiesByPerson.get(key) ?? []) c.companies.add(co);
    contacts.set(url, c);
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

async function fetchExistingUrls(notion: Client, dataSourceId: string): Promise<Set<string>> {
  const urls = new Set<string>();
  let cursor: string | undefined;
  do {
    const res = await notion.dataSources.query({ data_source_id: dataSourceId, start_cursor: cursor, page_size: 100 });
    for (const page of res.results) {
      if (!("properties" in page)) continue;
      const prop = page.properties[COL.url];
      if (prop?.type === "url" && typeof prop.url === "string") urls.add(normalizeLinkedinUrl(prop.url));
    }
    cursor = res.has_more && typeof res.next_cursor === "string" ? res.next_cursor : undefined;
  } while (cursor);
  return urls;
}

const longest = (s: Set<string>) => [...s].sort((a, b) => b.length - a.length)[0] ?? "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const apiKey = process.env.NOTION_API_KEY?.trim();
  const databaseId = process.env.NOTION_DATABASE_ID?.trim();
  if (!apiKey || !databaseId) throw new Error("NOTION_API_KEY and NOTION_DATABASE_ID must be set.");

  const notion = new Client({ auth: apiKey });
  const dataSourceId = await resolveDataSourceId(notion, databaseId);
  const existing = await fetchExistingUrls(notion, dataSourceId);
  const contacts = buildContacts();
  const toAdd = [...contacts.values()].filter((c) => !existing.has(c.url));

  console.log(
    `${contacts.size} LinkedIn profiles in the app · ${existing.size} already in Notion · ${toAdd.length} to add` +
      (DRY_RUN ? " (dry run, nothing written)" : "")
  );

  const today = new Date().toISOString().slice(0, 10);
  let added = 0;
  for (const c of toAdd) {
    const name = longest(c.names); // fullest spelling, e.g. "Alexander T. Norton" over "Alexander Norton"
    const companies = [...c.companies].sort();
    console.log(`  + ${name} (${[...c.firms].join("; ")}) → ${companies.join(", ") || "no company"}`);
    if (DRY_RUN) continue;

    await notion.pages.create({
      parent: { type: "data_source_id", data_source_id: dataSourceId },
      properties: {
        [COL.person]: { title: [{ text: { content: name } }] },
        [COL.url]: { url: c.url },
        [COL.company]: { multi_select: companies.map((co) => ({ name: co.replace(/,/g, "") })) },
        [COL.firm]: { rich_text: [{ text: { content: [...c.firms].join("; ").slice(0, 2000) } }] },
        [COL.dateAdded]: { date: { start: today } },
      },
    });
    added++;
    await sleep(WRITE_DELAY_MS);
  }

  if (!DRY_RUN) console.log(`Done: added ${added} row(s) to Notion.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
