// Imports the Clarity Top 100 Excel export into data/clarity.json, for the companies that are
// also on the website (data/companies.json). Re-run whenever a new export arrives:
//
//   npm run import:clarity                       (uses the default file name in the repo root)
//   npm run import:clarity -- "path/to/file.xlsx"
//
// Sheets used: Summary (latest PPS, PPS changes, last round), Price History Weekly (chart),
// Funding Rounds (Efficiency table), About ("Data as-of"). Empty cells stay null.

import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import type { ClarityCompany, ClarityData, ClarityFundingRound } from "../src/types/clarity";

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_FILE = "Clarity Top 100 – Private Company PPS & Valuation History.xlsx";
const OUT = path.join(ROOT, "data/clarity.json");

// Clarity names that don't normalize to our company name.
const ALIASES: Record<string, string> = {
  ripplelabs: "ripple",
  anduril: "anduril-industries",
  perplexityai: "perplexity",
  sambanovasystems: "sambanova",
  zipline: "zipline-international",
  divergent: "divergent-3d",
  modallabs: "modal",
  "1xusholdco": "1x",
  cityblock: "cityblock-health",
  harbinger: "harbinger-motors",
  falai: "fal",
  moonshot: "moonshot-ai",
  colossallaboratoriesbiosciences: "colossal-biosciences",
  chaos: "chaos-industries",
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

type Cell = ExcelJS.CellValue;

function toText(v: Cell): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "object" && "richText" in v) return v.richText.map((t) => t.text).join("").trim() || null;
  if (typeof v === "object" && "text" in v) return String(v.text).trim() || null; // hyperlink cell
  if (typeof v === "object" && "result" in v) return toText(v.result as Cell); // formula cell
  const s = String(v).trim();
  return s === "" ? null : s;
}

function toNumber(v: Cell): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "object" && "result" in v) return toNumber(v.result as Cell);
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return String(v).trim() !== "" && Number.isFinite(n) ? n : null;
}

function toIsoDate(v: Cell): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object" && v !== null && "result" in v) return toIsoDate(v.result as Cell);
  const s = toText(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function rowsOf(sheet: ExcelJS.Worksheet): Cell[][] {
  const rows: Cell[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values = row.values as Cell[]; // 1-based: values[0] is empty
    rows.push(values.slice(1));
  });
  return rows;
}

function sheetByName(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  const sheet = wb.getWorksheet(name);
  if (!sheet) throw new Error(`Sheet "${name}" not found in the workbook`);
  return sheet;
}

function columnIndex(header: Cell[], label: string): number {
  const i = header.findIndex((h) => toText(h) === label);
  if (i < 0) throw new Error(`Column "${label}" not found (headers: ${header.map(toText).join(" | ")})`);
  return i;
}

async function main() {
  const file = path.resolve(ROOT, process.argv[2] ?? DEFAULT_FILE);
  if (!fs.existsSync(file)) throw new Error(`Excel file not found: ${file}`);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);

  const siteCompanies = JSON.parse(fs.readFileSync(path.join(ROOT, "data/companies.json"), "utf8")) as {
    id: string;
    name: string;
  }[];
  const idByNorm = new Map(siteCompanies.map((c) => [norm(c.name), c.id]));
  const matchId = (clarityName: string) => ALIASES[norm(clarityName)] ?? idByNorm.get(norm(clarityName)) ?? null;

  // About → Data as-of
  let asOf: string | null = null;
  for (const row of rowsOf(sheetByName(wb, "About"))) {
    if (toText(row[0]) === "Data as-of") asOf = toIsoDate(row[1]);
  }

  // Summary
  const [sHeader, ...sRows] = rowsOf(sheetByName(wb, "Summary"));
  const S = {
    company: columnIndex(sHeader, "Company"),
    pps: columnIndex(sHeader, "Latest Clarity PPS ($)"),
    ppsAsOf: columnIndex(sHeader, "PPS as-of"),
    c3: columnIndex(sHeader, "PPS change 3M"),
    c6: columnIndex(sHeader, "PPS change 6M"),
    c1y: columnIndex(sHeader, "PPS change 1Y"),
    lrType: columnIndex(sHeader, "Last round type"),
    lrDate: columnIndex(sHeader, "Last round date"),
    lrVal: columnIndex(sHeader, "Last round valuation ($)"),
    lrPps: columnIndex(sHeader, "Last round PPS ($)"),
    notes: columnIndex(sHeader, "Notes"),
    url: columnIndex(sHeader, "Clarity URL"),
  };

  const companies: Record<string, ClarityCompany> = {};
  const nameToId = new Map<string, string>();
  const unmatched: string[] = [];
  for (const r of sRows) {
    const name = toText(r[S.company]);
    if (!name) continue;
    const id = matchId(name);
    if (!id) {
      unmatched.push(name);
      continue;
    }
    nameToId.set(name, id);
    companies[id] = {
      clarityName: name,
      latestPpsUsd: toNumber(r[S.pps]),
      ppsAsOf: toIsoDate(r[S.ppsAsOf]),
      ppsChange3M: toNumber(r[S.c3]),
      ppsChange6M: toNumber(r[S.c6]),
      ppsChange1Y: toNumber(r[S.c1y]),
      lastRoundType: toText(r[S.lrType]),
      lastRoundDate: toIsoDate(r[S.lrDate]),
      lastRoundValuationUsd: toNumber(r[S.lrVal]),
      lastRoundPpsUsd: toNumber(r[S.lrPps]),
      // The Notes column says so when the latest round has no price and an earlier one is used.
      lastRoundPpsFrom: toText(r[S.notes])?.match(/Last round PPS is from (.+? \(\d{4}-\d{2}-\d{2}\))/)?.[1] ?? null,
      ...(/share basis may differ/.test(toText(r[S.notes]) ?? "") ? { lastRoundPpsUnsure: true as const } : {}),
      clarityUrl: toText(r[S.url]),
      priceHistory: [],
      fundingRounds: [],
    };
  }

  // Price History Weekly: first column = date, one column per company (Clarity name as header)
  const [pHeader, ...pRows] = rowsOf(sheetByName(wb, "Price History Weekly"));
  pHeader.forEach((h, col) => {
    const id = col > 0 ? nameToId.get(toText(h) ?? "") : undefined;
    if (!id) return;
    for (const r of pRows) {
      const date = toIsoDate(r[0]);
      const price = toNumber(r[col]);
      if (date && price !== null) companies[id].priceHistory.push({ date, price });
    }
    companies[id].priceHistory.sort((a, b) => a.date.localeCompare(b.date));
  });

  // Funding Rounds
  const [fHeader, ...fRows] = rowsOf(sheetByName(wb, "Funding Rounds"));
  const F = {
    company: columnIndex(fHeader, "Company"),
    date: columnIndex(fHeader, "Date"),
    type: columnIndex(fHeader, "Round type"),
    amount: columnIndex(fHeader, "Amount raised ($)"),
    valuation: columnIndex(fHeader, "Valuation ($, post-money per Clarity)"),
    pps: columnIndex(fHeader, "Price per share ($)"),
  };
  for (const r of fRows) {
    const id = nameToId.get(toText(r[F.company]) ?? "");
    if (!id) continue;
    const round: ClarityFundingRound = {
      date: toIsoDate(r[F.date]),
      roundType: toText(r[F.type]),
      amountRaisedUsd: toNumber(r[F.amount]),
      valuationUsd: toNumber(r[F.valuation]),
      pricePerShareUsd: toNumber(r[F.pps]),
    };
    companies[id].fundingRounds.push(round);
  }

  const out: ClarityData = { asOf, sourceFile: path.basename(file), companies };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");

  const ids = Object.keys(companies);
  console.log(`Clarity data as of ${asOf ?? "?"}: ${ids.length} companies matched the website → ${path.relative(ROOT, OUT)}`);
  for (const id of ids) {
    const c = companies[id];
    console.log(
      `  ${id.padEnd(24)} PPS ${c.latestPpsUsd ?? "—"} · ${c.priceHistory.length} weekly points · ${c.fundingRounds.length} rounds`
    );
  }
  console.log(`Not on the website (skipped): ${unmatched.length}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
