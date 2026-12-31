import { NextResponse } from "next/server";
import { getAccessPeople } from "@/lib/accessPeople";
import { getInvestors, isInvestorsEnabled } from "@/lib/attioInvestors";
import type { InvestorData } from "@/types/investor";

// No force-dynamic: it could bypass the ready copy in attioInvestors.ts. A GET handler runs per request anyway.
export const maxDuration = 60;

// Kept at the CDN as well. A redeploy (INVESTORS_ENABLED=0) empties it.
const cached = { "Cache-Control": "public, max-age=0, s-maxage=600, stale-while-revalidate=86400", "X-Robots-Tag": "noindex" };
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

export async function GET() {
  if (!isInvestorsEnabled()) return NextResponse.json({ configured: false, investors: [], access: [], places: [] } satisfies InvestorData, { headers });
  try {
    const { investors, places } = await getInvestors();
    return NextResponse.json({ configured: true, investors, ...(await getAccessPeople(places)) } satisfies InvestorData, { headers: cached });
  } catch (err) {
    console.error("[api/investors]", (err as Error).message);
    return NextResponse.json({ error: "Could not load investors from Attio" }, { status: 502, headers });
  }
}
