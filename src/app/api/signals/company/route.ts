import { NextResponse, type NextRequest } from "next/server";
import { lookUp } from "@/lib/companyLookup";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const name = (request.nextUrl.searchParams.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .&'’+-]{1,48}$/u.test(name)) return NextResponse.json({ error: "Not a company name" }, { status: 400 });
  try {
    const { signals, complete } = await lookUp(name);
    return NextResponse.json({ signals, complete }, { headers: { "Cache-Control": `public, max-age=0, s-maxage=${complete ? 3600 : 120}`, "X-Robots-Tag": "noindex" } });
  } catch (err) {
    console.error("[api/signals/company]", (err as Error).message);
    return NextResponse.json({ error: "Search failed" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
