import { NextResponse } from "next/server";
import { companies } from "@/lib/companies";
import { getCompanyNews } from "@/lib/companyNews";
import { fetchLiveCompanyNews } from "@/lib/liveCompanyNews";

export const maxDuration = 30;

// Cached at the CDN for an hour, with no stale-while-revalidate: the first visitor after an hour
// waits for a fresh search instead of being shown old news. A partly failed search is retried sooner.
export async function GET(_request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  const company = companies.find((c) => c.id === companyId);
  if (!company) return NextResponse.json({ error: "Unknown company" }, { status: 404 });

  const { articles, complete } = await fetchLiveCompanyNews(company.id, company.name, await getCompanyNews(company.id));
  return NextResponse.json(
    { articles, checkedAt: new Date().toISOString() },
    { headers: { "Cache-Control": `public, max-age=0, s-maxage=${complete ? 3600 : 120}` } }
  );
}
