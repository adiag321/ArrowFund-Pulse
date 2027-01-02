import { NextResponse } from "next/server";
import { isInvestorsEnabled } from "@/lib/attioInvestors";
import { getDealDesk } from "@/lib/dealDesk";
import type { DealDeskData } from "@/types/dealDesk";

export const maxDuration = 60;

// One minute and no older copy after that: a block deleted in Attio must not come back.
const cached = { "Cache-Control": "public, max-age=0, s-maxage=60", "X-Robots-Tag": "noindex" };
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

// Shares the Investors tab's switch: both show names from Attio.
export async function GET() {
  if (!isInvestorsEnabled()) return NextResponse.json({ configured: false, blocks: [], market: {}, rounds: {}, sectors: {}, buyers: {}, counts: {} } satisfies DealDeskData, { headers });
  try {
    return NextResponse.json(await getDealDesk(), { headers: cached });
  } catch (err) {
    console.error("[api/deal-desk]", (err as Error).message);
    return NextResponse.json({ error: "Could not load blocks from Attio" }, { status: 502, headers });
  }
}
