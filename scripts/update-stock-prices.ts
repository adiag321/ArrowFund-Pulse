// Saves the listed companies' share prices to data/stock-prices.json, the copy used when Yahoo doesn't answer.
// npm run update:stocks
import { writeFileSync } from "node:fs";
import { companies } from "../src/lib/companies";
import { fetchStockHistory } from "../src/lib/stockPrices";

async function main() {
  const listings = companies.flatMap((c) => c.publicListing ?? []);
  const entries = await Promise.all(listings.map(async (l) => [l.ticker, await fetchStockHistory(l)] as const));
  writeFileSync("data/stock-prices.json", `${JSON.stringify(Object.fromEntries(entries))}\n`);
  for (const [ticker, history] of entries) console.log(ticker, history.length, "days, latest", history.at(-1));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
