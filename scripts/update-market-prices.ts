// Second opinions on private share prices, for the Deal Desk: Nasdaq Private Market's estimate (twice a month) and
// Caplight's monthly price, read from their public company pages into data/market-prices.json. Run: npm run update:prices
// (or with company ids after --). Pages are matched by name and checked against the page's own title, so a company with a
// similar name is skipped, never guessed.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

type Price = { name: string; price: number; date: string; url: string };
type Company = { id: string; name: string; publicListing?: unknown };

const FILE = path.join(process.cwd(), "data/market-prices.json");
const AGENT = { "User-Agent": "Mozilla/5.0 (compatible; price-check)" };
const PARALLEL = 3; // per site, with a pause after each page
const PAUSE_MS = 250;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&#8217;|&#8216;|&rsquo;|&#0?39;/g, "")
    .replace(/&#038;|&amp;|&/g, "and")
    .replace(/\(.*?\)|['’.,]/g, "")
    .replace(/\b(inc|llc|ltd|corp|corporation|technologies|technology|labs?|ai|the|company|industries|international|network|markets?|trading|space|systems|robotics|energy)\b/g, " ")
    .replace(/[^a-z0-9]/g, "");
const exact = (s: string) => s.toLowerCase().replace(/&amp;|&/g, "and").replace(/[^a-z0-9]/g, "");
// Pages filed under another name. Left: our company id.
const OTHER_NAMES: Record<string, string[]> = {
  "anduril-industries": ["Anduril"],
  "zipline-international": ["Zipline"],
  "cognition": ["Cognition AI", "Cognition Labs"],
  "figure-ai": ["Figure"],
  "fal": ["fal.ai"],
};

const get = async (url: string) => {
  const res = await fetch(url, { headers: AGENT });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
};
const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const iso = (d: string) => new Date(`${d} UTC`).toISOString().slice(0, 10);

const SITES = [
  {
    name: "Nasdaq Private Market",
    index: "https://www.nasdaqprivatemarket.com/sitemap_index.xml",
    maps: /company-sitemap/,
    title: /<title>(?:Sell or Invest in )?(.+?) Stock/,
    read: (html: string) => {
      const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      // Some pages have no such sentence, only the same figure in their description.
      const m = text.match(/price per share was \$([\d,]+\.\d\d) as of ([A-Z][a-z]+ \d{1,2}, \d{4})/) ?? html.match(/NPM Price on .{1,60}? stock is \$([\d,]+\.\d\d) as of ([A-Z][a-z]+ \d{1,2}, \d{4})/);
      return m && { price: Number(m[1].replace(/,/g, "")), date: iso(m[2]) };
    },
  },
  {
    name: "Caplight",
    index: "https://www.caplight.com/sitemap.xml",
    maps: /companies/,
    title: /<title>(.+?) Share Price: \$/,
    read: (html: string) => {
      // The newest month of its price history: "Nov 30, 2026 , $73.15 per share"
      const points = [...html.replace(/<[^>]+>/g, " ").matchAll(/([A-Z][a-z]{2} \d{1,2}, \d{4})\s*,\s*\$([\d,]+\.\d\d)\s+per share/g)];
      const last = points.at(-1);
      return last ? { price: Number(last[2].replace(/,/g, "")), date: iso(last[1]) } : null;
    },
  },
];

async function main() {
  const only = process.argv.slice(2).filter((a) => a !== "--");
  const all = JSON.parse(readFileSync(path.join(process.cwd(), "data/companies.json"), "utf8")) as Company[];
  const companies = all.filter((c) => !c.publicListing && (only.length === 0 || only.includes(c.id)));
  const known = JSON.parse(readFileSync(path.join(process.cwd(), "data/researched-companies.json"), "utf8")) as Record<string, { priceSources?: Price[] }>;
  let old: Record<string, Price[]> = {};
  try {
    old = JSON.parse(readFileSync(FILE, "utf8"));
  } catch {}

  const found: Record<string, Price[]> = {};
  const skipped: string[] = [];
  await Promise.all(
    SITES.map(async (site) => {
      const maps = locs(await get(site.index)).filter((u) => site.maps.test(u));
      const pages: string[] = [];
      for (const m of maps) pages.push(...locs(await get(m)).filter((u) => /\/company\/[^/]+\/?$/.test(u)));
      const bySlug = new Map(pages.map((u) => [exact(u.split("/company/")[1]), u]));
      const queue = companies.flatMap((c) => {
        const names = [c.name, c.id, ...(OTHER_NAMES[c.id] ?? [])];
        const url = known[c.id]?.priceSources?.find((p) => p.name === site.name)?.url ?? names.map((n) => bySlug.get(exact(n))).find(Boolean) ?? bySlug.get(norm(c.name));
        return url ? [{ c, url, names }] : [];
      });
      console.log(`${site.name}: ${pages.length} company pages, ${queue.length} of ours`);
      await Promise.all(
        Array.from({ length: PARALLEL }, async () => {
          for (let job = queue.shift(); job; job = queue.shift()) {
            const { c, url, names } = job;
            try {
              const html = await get(url);
              const title = html.match(site.title)?.[1];
              const point = site.read(html);
              if (point && title && names.some((n) => norm(n) === norm(title) || exact(n) === exact(title))) (found[c.id] ??= []).push({ name: site.name, ...point, url });
              else if (point) skipped.push(`${site.name}: ${c.name} is not "${title}"`);
            } catch (err) {
              skipped.push((err as Error).message);
            }
            await new Promise((r) => setTimeout(r, PAUSE_MS));
          }
        })
      );
    })
  );
  // A page that could not be read today keeps its last price.
  const merged: Record<string, Price[]> = {};
  for (const id of [...new Set([...Object.keys(old), ...Object.keys(found)])].sort()) {
    const byName = new Map([...(old[id] ?? []), ...(found[id] ?? [])].map((p) => [p.name, p]));
    merged[id] = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  writeFileSync(FILE, `${JSON.stringify(merged, null, 1)}\n`);
  console.log(`${Object.keys(merged).length} companies with a price`);
  if (skipped.length) console.log(`Skipped:\n${skipped.join("\n")}`);
}

main();
