import { NextResponse } from "next/server";
import { isInvestorsEnabled } from "@/lib/attioInvestors";
import { getDealDesk } from "@/lib/dealDesk";
import type { DeskCounts } from "@/types/dealDesk";

export const maxDuration = 60;

// As short as the Deal Desk's own copy, so both show the same numbers.
const cached = { "Cache-Control": "public, max-age=0, s-maxage=60", "X-Robots-Tag": "noindex" };
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

/** Only how many blocks and buyers each company has: no names, for Market Signals and the company cards. */
export async function GET() {
  if (!isInvestorsEnabled()) return NextResponse.json({} satisfies DeskCounts, { headers });
  try {
    return NextResponse.json((await getDealDesk()).counts, { headers: cached });
  } catch (err) {
    console.error("[api/deal-desk/counts]", (err as Error).message);
    return NextResponse.json({ error: "Could not load blocks from Attio" }, { status: 502, headers });
  }
}
