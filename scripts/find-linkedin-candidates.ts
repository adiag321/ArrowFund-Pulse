// Finds LinkedIn candidates for SPV Related Persons / entities that have no verified URL yet in
// data/linkedin-profiles.json, using the Keenable search API restricted to linkedin.com.
//
// Strict rule (same as the hand-verified entries): a profile is only auto-accepted when
//   1. the name matches (first + last name in the profile title, or "First L." with the last name
//      in the URL slug), AND
//   2. the profile's title/snippet mentions something from that person's filing context: the SPV
//      sponsor (e.g. "Mana" for "Mana Anduril 2, LP"), the portfolio company, the issuer's legal
//      name, or another entity named on the same SPV's filings,
// and exactly one profile passes. Anything else is written to the review list, never auto-applied.
//
// Usage:   npx tsx scripts/find-linkedin-candidates.ts            (search, write data/linkedin-candidates.json)
//          npx tsx scripts/find-linkedin-candidates.ts --apply    (also write auto-accepted URLs into
//                                                                  data/linkedin-profiles.json)
// Env:     KEENABLE_API_KEY (.env.local). Research-only: the website and cron jobs never need it.

import { config } from "dotenv";
import fs from "fs";
import path from "path";
import companiesData from "../data/companies.json";
import companyDetailsData from "../data/company-details.json";
import type { CompanyDetail } from "../src/types/companyDetail";
import { cleanSpvName, isSpvEntity } from "../src/lib/linkedinProfiles";

config({ path: ".env.local", quiet: true });

const APPLY = process.argv.includes("--apply");
const PROFILES_PATH = path.join(process.cwd(), "data/linkedin-profiles.json");
const OUT_PATH = path.join(process.cwd(), "data/linkedin-candidates.json");
const CONCURRENCY = 4;

type Hit = { title: string; url: string; snippet: string };
type Candidate = { url: string; title: string; snippet: string; nameMatch: "full" | "partial"; contextHits: string[] };
type Result = {
  raw: string;
  type: "person" | "entity";
  companies: string[];
  spvs: string[];
  context: string[];
  queries: string[];
  status: "auto" | "review" | "none";
  acceptedUrl?: string;
  candidates: Candidate[];
};

// ---------- text helpers ----------

const GENERIC = new Set(
  (
    "llc l.l.c lp l.p inc inc. ltd ltd. limited corp corporation co co. company fund funds spv series " +
    "a an of the and & protected co-invest coinvest gp general partner partners partnership holdings " +
    "capital ventures venture management manager managers advisors advisers investment investments " +
    "master feeder opportunities opportunity vehicle trust group global equity platform private " +
    "markets securities administration admin i ii iii iv v vi vii viii ix x xi xii " +
    "na n/a none industries labs technologies technology ai systems inc. business shield"
  ).split(" ")
);

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);

function containsPhrase(haystack: string, phrase: string): boolean {
  const p = words(phrase).join(" ");
  if (!p) return false;
  return ` ${words(haystack).join(" ")} `.includes(` ${p} `);
}

/** Distinctive part of an SPV/entity name: "Mana Anduril 2, LP" → "Mana" (company words removed). */
function distinctive(name: string, companyWords: Set<string>): string {
  const kept = cleanSpvName(name)
    .replace(/\(.*?(\)|$)/g, " ") // also drops an unclosed "(…" left by truncated filing names
    .split(/[\s,]+/)
    .filter((w) => {
      const n = norm(w).replace(/[^a-z0-9/&.-]/g, "");
      return n && !GENERIC.has(n) && !companyWords.has(n) && !/^\d+$/.test(n);
    });
  return kept.slice(0, 3).join(" ");
}

/** "DERMOT J. BOLGER" / "Ronald Zazworsky, Jr." / "/s/ Ye Chen" → { first, last, full }. */
function personName(raw: string) {
  const cleaned = cleanSpvName(raw)
    .replace(/,?\s*(Jr\.?|Sr\.?|III|II|IV|Esq\.?|LL\.?M\.?|CFA|CPA)\b/gi, "")
    .replace(/,/g, " ")
    .trim();
  const parts = cleaned.split(/\s+/).filter((p) => !/^[A-Za-z]\.?$/.test(p)); // drop middle initials
  const titled = parts.map((p) => (p === p.toUpperCase() ? p[0] + p.slice(1).toLowerCase() : p));
  return { first: titled[0] ?? "", last: titled[titled.length - 1] ?? "", full: titled.join(" ") };
}

function nameMatch(raw: string, hit: Hit): "full" | "partial" | null {
  const { first, last } = personName(raw);
  const title = hit.title.split(/[|–-]/)[0];
  const slug = norm(hit.url.split("/in/")[1] ?? "");
  const lastN = words(last).join("");
  const hasLast = containsPhrase(title, last) || (lastN.length >= 4 && slug.includes(lastN));
  const hasFirst = containsPhrase(title, first);
  // "Morgan S." style titles: first name + last initial, full last name in the slug
  const initialOnly = new RegExp(`\\b${words(first).join(" ")}\\s+${lastN[0]}\\b`).test(words(title).join(" "));
  if (hasFirst && (containsPhrase(title, last) || (initialOnly && slug.includes(lastN)))) return "full";
  // Reversed filing order ("Beatty David")
  if (containsPhrase(title, first) && containsPhrase(title, last)) return "full";
  if (hasLast) return "partial"; // e.g. nickname ("Narsi" for "Narasimham") → review only
  return null;
}

const canonicalProfile = (url: string) => {
  const m = url.match(/linkedin\.com\/(in|company)\/([^/?#]+)/i);
  return m ? `https://www.linkedin.com/${m[1].toLowerCase()}/${decodeURIComponent(m[2])}/` : null;
};

// ---------- Keenable ----------

async function search(query: string, attempt = 0): Promise<Hit[]> {
  const res = await fetch("https://api.keenable.ai/v1/search", {
    method: "POST",
    headers: { "X-API-Key": process.env.KEENABLE_API_KEY!.trim(), "Content-Type": "application/json" },
    body: JSON.stringify({ query, site: "linkedin.com", max_results: 10, snippet_max_length: 600 }),
  });
  if (res.status === 429 && attempt < 5) {
    const wait = Number(res.headers.get("retry-after") ?? 5);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return search(query, attempt + 1);
  }
  if (res.status === 402) throw new Error("Keenable credits exhausted (402).");
  if (!res.ok) throw new Error(`Keenable ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as { results?: Hit[] };
  return json.results ?? [];
}

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    })
  );
  return out;
}

// ---------- main ----------

async function main() {
  if (!process.env.KEENABLE_API_KEY?.trim()) throw new Error("KEENABLE_API_KEY is not set in .env.local");
  const profiles = JSON.parse(fs.readFileSync(PROFILES_PATH, "utf8"));
  const done = new Set([...Object.keys(profiles.spvPeople), ...Object.keys(profiles.spvEntities)]);

  const companyName = new Map(companiesData.map((c) => [c.id, c.name]));
  const details = companyDetailsData as Record<string, CompanyDetail>;

  // Who appears on which SPV, and which entities share each SPV (for context terms).
  const info = new Map<string, { companies: Set<string>; spvs: Set<string> }>();
  const entitiesBySpv = new Map<string, Set<string>>();
  for (const [id, d] of Object.entries(details)) {
    for (const p of d.spvRelatedPersons ?? []) {
      const i = info.get(p.personOrEntity) ?? { companies: new Set(), spvs: new Set() };
      i.companies.add(companyName.get(id) ?? id);
      i.spvs.add(p.spvName);
      info.set(p.personOrEntity, i);
      if (isSpvEntity(p.personOrEntity)) {
        if (!entitiesBySpv.has(p.spvName)) entitiesBySpv.set(p.spvName, new Set());
        entitiesBySpv.get(p.spvName)!.add(p.personOrEntity);
      }
    }
  }

  const todo = [...info.keys()].filter((raw) => !done.has(raw) && !/^\s*n\/?a\s*$/i.test(raw));
  console.log(`${todo.length} SPV names without a verified LinkedIn URL; searching…`);

  // Entities: one search per distinct firm core, reused across its variants.
  const entityCache = new Map<string, Promise<Hit[]>>();

  const results = await pool(todo, CONCURRENCY, async (raw, idx): Promise<Result> => {
    const { companies, spvs } = info.get(raw)!;
    const type = isSpvEntity(raw) ? "entity" : "person";
    const companyWords = new Set([...companies].flatMap((c) => words(c)));
    const context = new Set<string>();
    for (const c of companies) {
      context.add(c);
      const firstWord = c.split(/\s+/)[0];
      if (firstWord.length >= 4) context.add(firstWord); // "Anduril" for "Anduril Industries"
    }
    for (const s of spvs) {
      const d = distinctive(s, companyWords);
      if (d.length >= 3) context.add(d);
      for (const e of entitiesBySpv.get(s) ?? []) {
        const de = distinctive(e, companyWords);
        if (de.length >= 4) context.add(de);
      }
    }
    const ctx = [...context];
    const queries: string[] = [];
    const candidates = new Map<string, Candidate>();

    const consider = (hits: Hit[], kind: "in" | "company") => {
      for (const h of hits) {
        const url = canonicalProfile(h.url);
        if (!url || !url.includes(`/${kind}/`) || candidates.has(url)) continue;
        const text = `${h.title}\n${h.snippet}`;
        const contextHits = ctx.filter((c) => containsPhrase(text, c));
        if (kind === "in") {
          const nm = nameMatch(raw, h);
          if (nm) candidates.set(url, { url, title: h.title, snippet: h.snippet.slice(0, 400), nameMatch: nm, contextHits });
        } else {
          const core = distinctive(raw, new Set());
          if (core && containsPhrase(h.title.split("|")[0], core))
            candidates.set(url, { url, title: h.title, snippet: h.snippet.slice(0, 400), nameMatch: "full", contextHits });
        }
      }
    };
    const accepted = () => [...candidates.values()].filter((c) => c.nameMatch === "full" && c.contextHits.length > 0);

    if (type === "person") {
      const { full } = personName(raw);
      const sponsorHints = ctx.filter((c) => ![...companies].includes(c) && !companies.has(c));
      const q1 = `"${full}" ${sponsorHints[0] ?? [...companies][0]}`;
      queries.push(q1);
      consider(await search(q1), "in");
      if (accepted().length !== 1) {
        const q2 = `"${full}" ${[...companies][0]}`;
        if (q2 !== q1) {
          queries.push(q2);
          consider(await search(q2), "in");
        }
      }
    } else {
      const core = distinctive(raw, new Set());
      if (core) {
        queries.push(core);
        if (!entityCache.has(core)) entityCache.set(core, search(`${core} company`));
        consider(await entityCache.get(core)!, "company");
      }
    }

    const ok = accepted();
    const uniq = new Set(ok.map((c) => c.url));
    const status: Result["status"] = uniq.size === 1 ? "auto" : candidates.size > 0 ? "review" : "none";
    if ((idx + 1) % 25 === 0) console.log(`  …${idx + 1}/${todo.length}`);
    return {
      raw,
      type,
      companies: [...companies],
      spvs: [...spvs],
      context: ctx,
      queries,
      status,
      acceptedUrl: status === "auto" ? ok[0].url : undefined,
      candidates: [...candidates.values()],
    };
  });

  fs.writeFileSync(OUT_PATH, JSON.stringify(results, null, 2) + "\n");
  const count = (t: string, s: string) => results.filter((r) => r.type === t && r.status === s).length;
  console.log(
    `people: ${count("person", "auto")} auto-accepted · ${count("person", "review")} to review · ${count("person", "none")} no candidate\n` +
      `entities: ${count("entity", "auto")} auto-accepted · ${count("entity", "review")} to review · ${count("entity", "none")} no candidate\n` +
      `Wrote ${path.relative(process.cwd(), OUT_PATH)}`
  );

  if (APPLY) {
    let n = 0;
    for (const r of results) {
      if (r.status !== "auto" || !r.acceptedUrl) continue;
      (r.type === "person" ? profiles.spvPeople : profiles.spvEntities)[r.raw] = r.acceptedUrl;
      n++;
    }
    fs.writeFileSync(PROFILES_PATH, JSON.stringify(profiles, null, 2) + "\n");
    console.log(`Applied ${n} auto-accepted URL(s) to data/linkedin-profiles.json`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
