import { readBlobJson } from "@/lib/blobJson";
import type { CompanyDetail } from "@/types/companyDetail";
import companyDetailsData from "../../data/company-details.json";

export const COMPANY_DETAILS_BLOB_PATHNAME = "company-details.json";

function readLocal(): Record<string, CompanyDetail> {
  return companyDetailsData as Record<string, CompanyDetail>;
}

const readFromBlob = () => readBlobJson<Record<string, CompanyDetail>>(COMPANY_DETAILS_BLOB_PATHNAME);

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
