import { NextResponse } from "next/server";
import { isInvestorsEnabled } from "@/lib/attioInvestors";
import { getOutreachContacts } from "@/lib/outreach";
import type { OutreachContacts } from "@/types/outreach";

export const maxDuration = 60;

const cached = { "Cache-Control": "public, max-age=0, s-maxage=600, stale-while-revalidate=86400", "X-Robots-Tag": "noindex" };
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

// Shares the Investors tab's switch: both show names from Attio.
export async function GET() {
  if (!isInvestorsEnabled()) return NextResponse.json({ configured: false, firms: {}, saved: {}, people: {}, access: [] } satisfies OutreachContacts, { headers });
  try {
    return NextResponse.json(await getOutreachContacts(), { headers: cached });
  } catch (err) {
    console.error("[api/outreach]", (err as Error).message);
    return NextResponse.json({ error: "Could not load contacts from Attio" }, { status: 502, headers });
  }
}
