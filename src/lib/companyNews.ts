import fs from "fs";
import path from "path";
import { head } from "@vercel/blob";
import type { Article } from "@/types/article";

const DATA_PATH = path.join(process.cwd(), "data", "company-news.json");
const BLOB_PATHNAME = "company-news.json";

function readLocalFile(): Record<string, Article[]> {
  if (!fs.existsSync(DATA_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(DATA_PATH, "utf-8"));
  } catch {
    return {};
  }
}

async function readFromBlob(): Promise<Record<string, Article[]> | null> {
  try {
    const meta = await head(BLOB_PATHNAME);
    const res = await fetch(meta.url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, Article[]>;
  } catch {
    return null;
  }
}

export async function getCompanyNews(id: string): Promise<Article[]> {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const blobNews = await readFromBlob();
    if (blobNews) return blobNews[id] ?? [];
  }
  return readLocalFile()[id] ?? [];
}
