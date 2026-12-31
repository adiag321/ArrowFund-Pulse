import { NextResponse } from "next/server";
import { getSignals } from "@/lib/marketSignals";

// No force-dynamic here: it would switch off the saved searches in marketSignals.ts. A GET handler runs per request anyway.
export const maxDuration = 60;

// Cached at the CDN too; when it expires, one visitor still gets the last list while it refreshes.
export async function GET() {
  try {
    const { complete, ...data } = await getSignals();
    return NextResponse.json(data, { headers: { "Cache-Control": `public, max-age=0, s-maxage=${complete ? 1800 : 600}, stale-while-revalidate=86400`, "X-Robots-Tag": "noindex" } });
  } catch (err) {
    console.error("[api/signals]", (err as Error).message);
    return NextResponse.json({ error: "Could not load signals" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
