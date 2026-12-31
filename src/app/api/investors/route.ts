import { NextResponse } from "next/server";
import { getAccessPeople } from "@/lib/accessPeople";
import { getInvestors, isInvestorsEnabled } from "@/lib/attioInvestors";
import type { InvestorData } from "@/types/investor";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

export async function GET() {
  if (!isInvestorsEnabled()) return NextResponse.json({ configured: false, investors: [], access: [], places: [] } satisfies InvestorData, { headers });
  try {
    const { investors, places } = await getInvestors();
    return NextResponse.json({ configured: true, investors, ...(await getAccessPeople(places)) } satisfies InvestorData, { headers });
  } catch (err) {
    console.error("[api/investors]", (err as Error).message);
    return NextResponse.json({ error: "Could not load investors from Attio" }, { status: 502, headers });
  }
}
