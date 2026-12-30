import type { NextRequest } from "next/server";
import { getBlocksForCompany, isAttioConfigured } from "@/lib/attioBlocks";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

export const maxDuration = 60;

// Without ATTIO_API_KEY this reports "not configured" and the page shows no blocks at all.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  if (!isAttioConfigured()) return Response.json({ configured: false, blocks: [] }, { headers: HEADERS });
  const { companyId } = await params;
  try {
    return Response.json({ configured: true, blocks: await getBlocksForCompany(companyId) }, { headers: HEADERS });
  } catch (err) {
    console.error("[api/blocks]", (err as Error).message);
    return Response.json({ error: "Could not load blocks from Attio" }, { status: 502, headers: HEADERS });
  }
}
