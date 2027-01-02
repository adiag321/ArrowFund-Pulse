import { NextResponse } from "next/server";
import { isInvestorsEnabled } from "@/lib/attioInvestors";
import { getNetwork } from "@/lib/attioNetwork";
import type { NetworkData } from "@/types/investor";

export const maxDuration = 60;

// Names, emails and phone numbers: kept by our own server only, never at the CDN or in a browser.
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

export async function GET() {
  if (!isInvestorsEnabled()) return NextResponse.json({ configured: false, people: [] } satisfies NetworkData, { headers });
  try {
    return NextResponse.json({ configured: true, people: await getNetwork() } satisfies NetworkData, { headers });
  } catch (err) {
    console.error("[api/network]", (err as Error).message);
    return NextResponse.json({ error: "Could not load the network from Attio" }, { status: 502, headers });
  }
}
