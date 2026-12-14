import { head } from "@vercel/blob";
import type { Company } from "@/types/company";
import companiesData from "../../data/companies.json";

export const COMPANIES_BLOB_PATHNAME = "companies.json";

// Static roster — ids/names/sector/region/description never auto-update, only `valuationUsd`/
// `valuation` do (kept in sync with company-details.json's consensusValuationUsd by the cron
// route, see src/lib/valuationSignals.ts). Used directly by generateStaticParams and anywhere
// that only needs the id list, where the Blob round-trip below isn't worth it.
export const companies: Company[] = companiesData;

// Single source of truth for when the static valuations/sectors in companies.json were
// captured (Yahoo Finance snapshot) — update this when the dataset is refreshed so the
// "as of" label in the UI can't silently go stale.
export const COMPANIES_AS_OF = "2026-11-04";

async function readFromBlob(): Promise<Company[] | null> {
  try {
    const meta = await head(COMPANIES_BLOB_PATHNAME);
    const res = await fetch(meta.url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as Company[];
  } catch {
    return null;
  }
}

// Blob-first, local-fallback — same pattern as companyDetails.ts. The Market Signal grid's
// card valuation reads through this instead of the static `companies` export so it never
// drifts from the detail page's auto-updated consensusValuationUsd.
// The static roster decides WHICH companies exist; Blob only supplies newer valuations for
// them. So a company added to data/companies.json shows up even before the cron has ever
// written it to Blob, and one removed from the roster disappears even if Blob still has it.
export async function getAllCompanies(): Promise<Company[]> {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const blobCompanies = await readFromBlob();
    if (blobCompanies) {
      const live = new Map(blobCompanies.map((c) => [c.id, c]));
      return companies.map((c) => {
        const b = live.get(c.id);
        return b ? { ...c, valuation: b.valuation, valuationUsd: b.valuationUsd } : c;
      });
    }
  }
  return companies;
}
