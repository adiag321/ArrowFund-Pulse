import { head } from "@vercel/blob";

const KEEP_MS = 60 * 1000;
const recent = new Map<string, { at: number; value: Promise<unknown> }>();

async function read(pathname: string): Promise<unknown> {
  try {
    const meta = await head(pathname);
    const res = await fetch(meta.url, { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** A JSON file in Vercel Blob, or null. Kept for a minute: a build renders every company page, and the free plan counts each read. */
export function readBlobJson<T>(pathname: string): Promise<T | null> {
  const kept = recent.get(pathname);
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.value as Promise<T | null>;
  const value = read(pathname);
  recent.set(pathname, { at: Date.now(), value });
  return value as Promise<T | null>;
}
