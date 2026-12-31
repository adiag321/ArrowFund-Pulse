import { NextResponse } from "next/server";
import { getInvestors, isInvestorsEnabled } from "@/lib/attioInvestors";
import type { InvestorData } from "@/types/investor";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

export async function GET() {
  if (!isInvestorsEnabled()) return NextResponse.json({ configured: false, investors: [], places: [] } satisfies InvestorData, { headers });
  try {
    return NextResponse.json({ configured: true, ...(await getInvestors()) } satisfies InvestorData, { headers });
  } catch (err) {
    console.error("[api/investors]", (err as Error).message);
    return NextResponse.json({ error: "Could not load investors from Attio" }, { status: 502, headers });
  }
}
