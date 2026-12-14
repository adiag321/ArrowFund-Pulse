import { head } from "@vercel/blob";
import type { CompanyDetail } from "@/types/companyDetail";
import companyDetailsData from "../../data/company-details.json";

export const COMPANY_DETAILS_BLOB_PATHNAME = "company-details.json";

function readLocal(): Record<string, CompanyDetail> {
  return companyDetailsData as Record<string, CompanyDetail>;
}

async function readFromBlob(): Promise<Record<string, CompanyDetail> | null> {
  try {
    const meta = await head(COMPANY_DETAILS_BLOB_PATHNAME);
    const res = await fetch(meta.url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, CompanyDetail>;
  } catch {
    return null;
  }
}

// The baked-in data/company-details.json is the bootstrap snapshot; once the cron job's
// valuation-signal extraction (src/lib/valuationSignals.ts) writes an update to Blob, that
// becomes the source of truth. Same Blob-first-then-local-fallback pattern as companyNews.ts.
export async function getAllCompanyDetails(): Promise<Record<string, CompanyDetail>> {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const blobData = await readFromBlob();
    // Local entries fill in companies the cron hasn't written to Blob yet; Blob wins otherwise.
    if (blobData) return { ...readLocal(), ...blobData };
  }
  return readLocal();
}

export async function getCompanyDetail(id: string): Promise<CompanyDetail | undefined> {
  const details = await getAllCompanyDetails();
  return details[id];
}
