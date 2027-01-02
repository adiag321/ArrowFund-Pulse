@AGENTS.md

# Project Reference

PE/VC market intelligence app, two tabs: **News** (live article feed) and **Market Signal**
(static directory of 460 high-valued private companies, each with a detail page).

## Tab 1: News (removed from the site)

**The tab was taken off the site on 2026-12-31; Market Signals is now the default tab (`/`).** `NewsFeed.tsx` is kept but not
rendered. The hourly fetch below still runs because Market Signals reads its articles (`wideArticles`).

General PE/VC news, continuously refreshed, same data for every visitor.

**Pipeline:** GNews API + NYT API + 9 RSS feeds → `src/lib/newsFetcher.ts` (`runFetch`) →
dedup/classify/tag → stored as one shared `Article[]` list.

- **Sources config:** `sources.config.json` — GNews/NYT queries, RSS feed URLs, keyword
  filters, firm names, sector keywords, PE/VC tag regexes (incl. `Acquisition`/`Merger`
  under `peTags`, `Acquisition` under `vcTags`). Edit this file to add sources or change
  classification, not the fetcher code.
- **Classification done per article** (`newsFetcher.ts` `toArticle`): `category` (PE vs VC),
  `tags` (deal-stage labels), `firms` (named PE/VC firms mentioned), `sector`.
- **Storage:** `data/news-data.json` locally; **Vercel Blob** (`news-data.json`) in
  production. Read path: `src/lib/articles.ts` (`getArticles`) — tries Blob first if
  `BLOB_READ_WRITE_TOKEN` is set, else falls back to the local file.
- **Update cadence:** hourly, via GitHub Actions (`.github/workflows/fetch-news.yml`, cron
  `0 * * * *`) → hits `/api/cron/fetch-news` (`src/app/api/cron/fetch-news/route.ts`), which
  calls `runFetch`, merges with whatever's already in Blob, writes back.
- **Manual/local run:** `npm run fetch:news` → `scripts/fetch-news.ts`, same `runFetch` logic,
  writes to the local JSON file instead of Blob.
- **UI:** `src/components/NewsFeed.tsx` + `FilterSidebar.tsx` (Time Period, Category, Firm,
  Sector filters, search). Rendered by `AppShell.tsx` when the "News" tab is active.
  `src/app/page.tsx` is `force-dynamic` so every page load re-reads the latest Blob data.

## Tab 2: Market Signal (`?section=market-signal`)

Directory of 460 companies (static profile data) → click a card → `/companies/[id]` detail
page (valuation chart, funding rounds, revenue, About, **and that company's own news feed**).

- **Company list:** `data/companies.json` (id, name, valuation, sector, region, description —
  the original 100 are a one-time Yahoo Finance snapshot; the 56 appended later came from the
  price export, with researched descriptions and `valuation` = the export's latest known round
  valuation ("—" / 0 if none), captured date in `COMPANIES_AS_OF`, `src/lib/companies.ts`).
  `id`/`name`/`sector`/`region`/`description` are static; `valuation`/`valuationUsd` **auto-sync**
  to `consensusValuationUsd` whenever a valuation signal fires (see Valuation Auto-Update) so
  the Market Signal grid card never drifts from the detail page's number. Read via
  `getAllCompanies()` (Blob first, local fallback) from `src/app/page.tsx`, passed down through
  `AppShell` → `CompanyDirectory`; the plain `companies` export stays the static list, used
  where only the id roster matters (`generateStaticParams`, the cron route's company loop).
- **Company detail data:** `data/company-details.json` (funding rounds, revenue, About
  copy — hand-researched, no fabricated numbers). Read via `src/lib/companyDetails.ts`
  (`getCompanyDetail`, `getAllCompanyDetails`) — Blob first (`company-details.json`) if
  `BLOB_READ_WRITE_TOKEN` is set, else the local file. `consensusValuationUsd`/`consensusAsOf`
  (→ Price (est.)), `lastRoundValuationUsd`/`lastRoundLabel`/`lastRoundDate`, and
  `fundingRounds` **auto-update** — see Valuation Auto-Update below. `revenue` and
  `aboutParagraphs` stay hand-researched/static (no reliable free signal for either).
- **Company-specific news** (the part that *does* refresh) — see below.
- **UI:** `CompanyDirectory.tsx` (grid + Industry filter + search) → `CompanyCard.tsx` →
  `/companies/[id]/page.tsx` (`generateStaticParams` over all 460 ids, `revalidate = 3600`
  — ISR, so the page itself rebuilds at most hourly to pick up new company news without a
  full redeploy).

### Company news (per-company, inside each detail page)

Three independent fetch tracks, one shared merge, because each source has a different quota:

```
┌─────────────┐   ┌──────────────┐   ┌─────────────┐
│  RSS track  │   │ GNews track  │   │  NYT track  │
│  free, no   │   │ 100 req/day  │   │ ~13s/req,   │
│  quota      │   │ free tier    │   │ small quota │
│             │   │              │   │             │
│ ALL 460     │   │ 30 companies │   │ 3 companies │
│ companies,  │   │ per run,     │   │ per run,    │
│ every run   │   │ rotating     │   │ rotating    │
│             │   │ cursor       │   │ cursor      │
└──────┬──────┘   └──────┬───────┘   └──────┬──────┘
       │                 │                  │
       └─────────────────┴──────────────────┘
                          │
              merge into existingNews[id]
              (mergeAndCapArticles — dedup,
               365-day lookback, cap 10/company)
                          │
                          ▼
              Vercel Blob: company-news.json
              (data/company-news.json locally)
```

- **Logic:** `src/lib/companyNewsFetcher.ts` — `fetchGNewsForCompany`, `fetchNYTForCompany`,
  `matchRssForCompany` (matches the shared RSS pool by company name **in the headline only**,
  so a passing mention doesn't count), `mergeAndCapArticles`.
- **Cron route:** `src/app/api/cron/fetch-company-news/route.ts`. Runs the RSS track against
  all 460 companies every invocation (free). Runs GNews/NYT against a batch picked from a
  rotating cursor stored in Blob (`company-news-cursor.json`, `company-news-nyt-cursor.json`)
  — a full GNews rotation takes ~4 daily runs, a full NYT rotation ~34 runs. Each run merges
  into whatever's already stored, so one track never erases another's results.
- **Update cadence:** daily, via GitHub Actions (`.github/workflows/fetch-company-news.yml`,
  cron `0 6 * * *`) → hits `/api/cron/fetch-company-news`.
- **Manual/local run:** `tsx scripts/fetch-company-news.ts <company-id> [...]` — one-shot,
  all tracks, for specific companies, writes to the local JSON file.
- **Read path:** `src/lib/companyNews.ts` (`getCompanyNews(id)`) — Blob first if
  `BLOB_READ_WRITE_TOKEN` is set, else local file. Called from `/companies/[id]/page.tsx`.

### Live company news (hourly, on page open)

The daily job above is only the fallback. When a company page opens, `CompanyNewsList.tsx` calls
`/api/company-news/[companyId]` → `src/lib/liveCompanyNews.ts`: three Google News searches (general;
Yahoo Finance/Bloomberg/CNBC/TechCrunch/PitchBook/PEI/TradingView/Morningstar/AlphaSense/Forge/Hiive;
X + LinkedIn), merged with the stored news and cached at the CDN for an hour. It does not depend on
the GitHub schedule, which often runs hours late. Headline + link only (many outlets are paywalled).
- Display-only: never written to Blob, so it cannot trigger valuation/revenue signals.
- `isAboutCompany` drops same-name stories. Names that are everyday words (Ramp, Fever, Kraken...)
  need an entry in `AMBIGUOUS` / `NOT_THE_COMPANY`; add one when a new company has such a name.
- Google answers 429 to bursts: don't loop it over all companies.

### Attio blocks on the price chart

`/api/blocks/[companyId]` → `src/lib/attioBlocks.ts` reads the team's Attio Blocks (read-only,
`ATTIO_API_KEY`, 1-minute cache); `BlocksPriceChart.tsx` draws them as hover dots. Without the key the
charts work as before. **There is no sign-in: with the key set, anyone who can open the deployment can
read names, prices and deal notes, so restrict access to it first.** Attio has no price field:
`src/lib/blockPricing.ts` reads PPS/valuation from the Terms text (stated price = filled dot). Without one, `estimatePrices` in `attioBlocks.ts` works it
out from what the notes say and draws a hollow dot whose card explains how (`ppsBasis`): size ÷ shares, a valuation ÷ the share count, or a round
("last round price", "same price as Series B", "37.5% below the last round": `findRoundReference` + `resolveRound`). Share count = last priced round, else other
blocks stating both, else the market price and its implied valuation. "Discount to the round" with no size, or nothing about price = the "No price" row.

### Market Signals tab (`?section=signals`)

`/api/signals` → `src/lib/marketSignals.ts`: grouped Google News searches (press, company sites from `data/company-sites.json`,
X/LinkedIn posts it indexes) plus SEC search (Form D filings named after a company = "New SPV"; S-1s), cached for an hour.
`src/lib/signalRules.ts` decides from the headline alone whether it is a signal, which type, and which company it is about, and
merges the same story from several outlets; tune the rules there. Display-only: never written to Blob. "Affects our deals" on top = signals about companies with blocks or buyers in Attio (`/api/deal-desk/counts`); the numbers themselves are not shown here or on the company cards, on request. Google answers 429 to bursts: keep `PARALLEL` low. (`market-signal` is the Companies tab's id.)
Typing a name in the tab's search box also calls `/api/signals/company?name=` → `src/lib/companyLookup.ts`: 12 months of news, X/LinkedIn, SEC, courts and
contracts for that one company, followed or not. Only signals are shown: general news, plain launches and routine SEC reports are left out on purpose. Companies in Attio without a page here are searched by name too (`trackedSignals`; names never go in the repo).
`src/lib/signalSources.ts` adds the free sources that are not news, each failing on its own: job pages (investor relations / SOX / public-company roles; boards in `data/company-job-boards.json`, read once a day), US contracts of $1M+
(usaspending.gov, companies in `CONTRACTORS`), bankruptcy courts (courtlistener.com) and the UK/EU merger and US Justice Department feeds.
`src/lib/wideSignals.ts` covers **every other company**, seed to IPO: wide Google News searches plus the News tab's articles (company name read from the
headline, `companyId: null`), all new Form D filings (fundraises and SPVs), S-1/F-1s, and chapter 11 cases. Filings marked `bulk` are
folded into one row per day. The stage (early/growth/late) is only what the headline states; directory companies count as late.
Early-stage companies the team asked for by name are in `EARLY_STAGE` in `marketSignals.ts`: each gets the search-box search (`lookUp`) and its news of the last 30 days simply joins the list (no separate section, on request).
**Left out** (`src/lib/signalImportance.ts`): companies in places the team does not work with (South Asia, Africa, Cambodia and its neighbours; the lists are there), local businesses, blank-check companies and headlines that are no
news. **Never leave a company out because it is small or not followed:** early-stage ones matter most to the team. Companies we follow are never dropped by place.
`.github/workflows/refresh-signals.yml` loads the API every 3 hours so the tab stays current without visitors.
Companies already listed must not be in the job boards file. Mutual fund reports (SEC NPORT) are left out: the SEC wants a contact email in each request.

### Investors tab (`?section=investors`)

`/api/investors` → `src/lib/attioInvestors.ts` reads investor-type people from Attio (a ready copy, renewed in the background every 10 minutes);
`InvestorsView.tsx` lists them by city and `InvestorGlobe.tsx` draws the globe (d3-geo + world-atlas).
City = the person's own, else their firm's, else one named in the Attio notes. With no city, the country (own, phone code, firm,
email ending) is listed without a dot (`whereIs` in `attioInvestors.ts`). Cities Attio has no coordinates for are in `src/lib/cityCoords.ts`.
Untyped Attio people (~3,200: vendors, lawyers, imported lists) are added only when `src/lib/investorRelevance.ts`
says so and Attio shows we have been in touch: firm type/category, form label, title, notes, or a firm name / email domain that is clearly a fund; edit its lists to tune.
The ~780 people of the Attio list "HeyReach Events" (a LinkedIn campaign) are left out on purpose: only people we contacted are added.
Anyone contacted and added by hand in the last 90 days with only a name on file is shown as "Type not set". Newest additions come first and have a 30-day button and "New" tag.
`wants` = the companies someone wants: interests they are linked to or brought in (`intermediary`, shown as "Has buyers for" unless the record carries their own name), plus
"companies of interest" on their record. Shown in Our Network, not here.
Everyone on the four priority lists (`PRIORITY_LISTS`) is added, whatever their type, with the button "Priority list"; people tagged Blacklist, Unethical or Sociopath never are.
Everyone on the Attio list "Asian Investor List" is added too, with its own button; the key needs the List Configuration + List Entries read scopes, else it is skipped.
The globe shows Attio investors (black dots). People named on the company pages (SPV Related Persons + Institutional Decision-Makers, entities
left out), merged to one entry per person by `src/lib/accessPeople.ts`, are on the Outreach tab; here they only appear in a tour stop's "who to invite". Their
city comes from `data/people-locations.json`: verified LinkedIn profile, else SEC filing address (often the
issuer's office), else the firm's head office, else the SPV's address; all but LinkedIn are labelled. New LinkedIn URLs or filings need a
city added there by hand, or the person lands in "No city".
Second button, "2027 tour": stops and events in `src/lib/tour2027.ts` (edit dates there; Venice and Beverly Hills belong to the Los Angeles stop),
shown by `TourPanel.tsx`. A stop lists everyone whose city is within its `miles`, split by last contact (90 days).
**Internal data, no sign-in:** anyone who can open the deployment can read it. Set `INVESTORS_ENABLED=0` and
redeploy to switch the tab and API off.

### Our Network tab (`?section=network`)

`/api/network` → `src/lib/attioNetwork.ts`: everyone in Attio who has to do with our deals, contacted or not, with email and phone; the same loader as the Investors tab (`loadPeople(true)`). Investors and brokers come first; the rest
is sorted by `networkType` in `src/lib/networkRelevance.ts` from the job title, bio, firm and notes in Attio (founder, investment firm, company insider, adviser, friend) and left out when nothing fits: vendors (Gusto, DocuSign, sales reps), mailboxes,
our own team, people with no details at all, and the tags Blacklist, Unethical, Sociopath. `data/network-types.json` = the bucket by Attio record id for people without a title in Attio, from their LinkedIn headline (looked up with the search API, only
when it is the exact profile linked in Attio; no names in the file, this repo is public). Two records of one person are merged. `area` = Asia (also everyone on the Asian list), Middle East, Europe, Americas.
"Companies they want" is here (`Wants.tsx`), no longer on the Investors tab: green dot = the Deal Desk has blocks worth offering (not Pass or Closed), linked with `?section=deal-desk&q=`.
Never cached at the CDN. **Emails and phone numbers are only sent with `NETWORK_CONTACTS=1`** (set locally, not on Vercel: the live site has no sign-in, so restrict access to it first). `NetworkView.tsx` draws everyone around ArrowFund, closer to the middle = more recent last contact (`RINGS`), in slices by kind (`KINDS`, one per person: the first that fits),
orange = on a priority list. Attio's last contact covers the whole team; it does not say who on the team.

### Deal Desk tab (`?section=deal-desk`)

`/api/deal-desk` → `src/lib/dealDesk.ts` scores the recent Attio blocks out of 100 and sorts it into Priority, Worth a look, Needs information, Pass or Closed;
`DealDeskView.tsx` shows them. Read-only. Points, limits and the wordings for structure and fees are in `src/lib/blockScore.ts` (Attio has no fields for
either, so they are read from the block's name and terms). Buyers = Attio interests that are not closed.
Duplicates: `src/lib/blockDuplicates.ts` shows a block once when it was logged several times. Our own team (people with an @arrowfund.co email in Attio) is never the source
or a buyer: their post is merged into the real source, or flagged. Pairs that can only be told from the notes go in `SAME_BLOCK` (record ids, no names).
Nothing old: blocks not added or updated (dated notes count) in 30 days are left out (`RECENT_DAYS`), and market prices older than 90 days are not used. Interests of any age count, but those older than 90 days for less (`dealDesk.ts`).
A block deleted in Attio is gone within about two minutes (an open page re-reads every two): keep the API cache short and without `stale-while-revalidate`.
The picture on top is `PriceMap.tsx`: one dot per company (its best block) in lanes of industries (`LANES`), against the market price or the newest round. Pointing at a company shows a small card; a click scrolls down by itself to
that company (`CompanyBlocks.tsx`, in place of the list of all blocks): its blocks in a short list, the best one first and already open with score, buyers, price check and terms (`BlockDetail.tsx`). No wide comparison table: it was too much at once. The line height follows the screen so the whole picture fits a laptop; companies that are only a Pass are hidden until "Show pass" is clicked.
Last round = the newest round with a valuation or share price (`lastPricedRound` in `dealDesk.ts`): loans and grants are skipped. Newer rounds than the sheet's go in `data/researched-companies.json` with their source.
Without any other price, the last round's share price is the market price for 180 days.
Market price = `src/lib/marketPrice.ts`: the middle of every source not older than 90 days (our sheet or the researched sources, plus `data/market-prices.json`: Nasdaq Private Market and
Caplight, read by `npm run update:prices`, about 3 minutes; run it every two weeks with the sheet). A source more than 1.4x away from the others is left out; without a majority the price is marked unsure and the block goes to Needs information. StockAnalysis, Hiive, Forge and Notice refuse automatic reading: don't work around that.
**Price rules** (`call` in `blockScore.ts`): the market price and the newest round (120 days, or stated in the notes) are compared one by one and never mixed into one number. Good = at or below both, close = at most 15% above,
too expensive = more than that above both (Pass), check = they disagree, only an unconfirmed round, or the sites are more than 2x apart (`marketRange`: "Price unclear: sites say $X to $Y", no percentage) → Needs information. Other sellers only give the rank. Discounts to primary / the last round are read from the notes (`findRoundReference`, `statedPrimary` in `blockPricing.ts`). `offer` ranks the sellers of one company and names the best.
`data/price-checks.json` is looked up by hand every two weeks: `prices` = second opinions where sources are missing or disagree, `reported` = rounds in the press that have not closed (dropped after 90 days; once closed, move them to
`researched-companies.json`). A share count that is off makes a valuation look dear: `impliedShares` there fixes it.
Priority needs a price, fees, structure and a market price, so a low price with unknown fees lands in Needs information.
Internal data, no sign-in: `INVESTORS_ENABLED=0` switches this tab off too.

### Outreach tab (`?section=outreach`)

`data/outreach.json`: 245 firms in 7 groups (`bank`, `early`, `growth`, `sec`, `buyout`, `fof`, `corp`), each firm in one group only, with their people most relevant first. `OutreachView.tsx` lists them next to
`OutreachHeatMap.tsx`: one tile per firm in its group's colour, full colour = contact in the last 90 days, medium = known (older contact, or connected on LinkedIn), light = no contact yet. Short tile names are in `SHORT` there;
`logo: true` means `public/logos/<id>.png` exists, other firms show their initials.
Static and picked by hand from LinkedIn search results: only people whose current job is at the firm, obvious fakes left out. Add or remove people there and change `checked`; money managed is as of `aumAsOf`.
Kept apart from `data/linkedin-profiles.json` on purpose, so these people are not sent to the Notion outreach database.
`/api/outreach` → `src/lib/outreach.ts` adds who we already know at each firm, live from Attio (renewed hourly). "Company access" = the people named on the company pages (`accessPeople.ts`), by company in `OutreachAccess.tsx`, and inside a firm when its funds hold our companies (`FUND_NAMES`). `ATTIO_NAMES` there holds firm names that Attio writes differently.
Where someone works = their company in Attio, else the employer in the LinkedIn campaign list "HeyReach Events", else "Partner at X" in their title or bio, else the work email ending (`EMAIL_ENDINGS`). On that list only people with an
event (accepted our request, or replied) count as known; the other ~660 are just targets and are shown as "saved in Attio, no contact yet". Bank mailboxes are left out.
60 firms have an empty `people` list: added because we know someone there, and those people come live from Attio, never written in the file (this repo is public). Add a firm only when it is large and someone there is a real contact.
Internal data, no sign-in: `INVESTORS_ENABLED=0` switches this tab off too.

### Valuation + revenue auto-update (no new API calls)

At the end of every `fetch-company-news` cron run, each company's full (already-fetched)
article list is re-scanned for a valuation/funding/revenue signal — this costs nothing extra,
it just reads text that was already pulled down for the news sections above.

- **Logic:** `src/lib/valuationSignals.ts` (valuation + funding rounds) and
  `src/lib/revenueSignals.ts` (ARR/revenue) — same pattern in both: `evaluateValuationMention`/
  `extractRevenueSignal` to detect, `applyValuationSignal`/`applyRevenueSignal` to write,
  `scanAndApplyValuationSignals`/`scanAndApplyRevenueSignals` to loop over every company —
  shared by the cron route **and** the local manual script (`scripts/fetch-company-news.ts`),
  so the same logic runs whether you're testing locally or deployed.
- **What triggers a signal:** the company name must appear in the article **headline**, and a
  dollar figure must sit next to an explicit phrase — valuation: "valued at $X", "$X billion
  valuation", "now worth $X", "valuation jumps/rises/climbs/soars to $X"; revenue: "$X ARR",
  "ARR of $X", "$X in (annualized) revenue", "revenue of/hits/reaches $X". Headline is checked
  **before** the body, so a body aside ("...was valued at $5B a year ago") doesn't win over
  the headline's current figure just by matching an earlier pattern.
- **Sanity gate:** the parsed number must be within 0.3x–4x of the company's current
  `consensusValuationUsd` (or latest `revenue[].amountUsd`, if any exists yet). Outside that
  band, the signal is **dropped**, never clamped or guessed — almost always means the regex
  caught an unrelated dollar figure in the same article. Valuation near-misses (name matched,
  phrase matched, but ratio failed) are logged separately instead of silently vanishing — see
  below.
- **What it writes:** `consensusValuationUsd`/`consensusAsOf`; `fundingRounds` (appended,
  tagged `source: "auto-detected"` + `sourceUrl`) + `lastRoundValuationUsd`/`lastRoundLabel`/
  `lastRoundDate` when the text also names a round ("Series B", "Seed"...) and a funding verb
  ("raises", "closes"...); `revenue[]` (appended, same `source`/`sourceUrl` tagging, `note`
  doubles as the methodology tag `EfficiencyTabs.tsx` already reads for "Run-rate" vs
  "Actual"). Only moves dates/values **forward in time** — an older figure than what's already
  on file is ignored. `companies.json`'s `valuationUsd`/`valuation` sync to the new
  `consensusValuationUsd` in the same run (see Market Signal section above).
- **What it deliberately does NOT touch:** `totalFundingUsd`/`totalFundingNote` and
  `aboutParagraphs` — correctly recomputing a running total requires knowing which historical
  rounds had disclosed vs. undisclosed raise amounts, which is exactly the fabrication-risk
  area that burned a manual merge earlier in this project. Those stay manual.
- **Idempotent:** `applyValuationSignal`/`applyRevenueSignal` return the exact same object
  reference when nothing actually changes (duplicate round/point, stale date, identical
  value), so re-scanning the same stored articles on every cron run is a no-op — it only
  writes to Blob and the audit log when something genuinely new is found.
- **Provenance in the UI:** auto-detected funding rounds show an "Auto-detected" badge in the
  `CompanyPriceChart.tsx` hover tooltip and as a methodology tag in `EfficiencyTabs.tsx`'s
  valuation-history table (via `PricePoint.source`/`YearlyValuationPoint.source`, threaded
  through `src/lib/pricing.ts`).
- **Audit trail, surfaced in the UI:** every applied change is appended to Vercel Blob
  `valuation-updates-log.json` (valuation/funding) or `revenue-updates-log.json` (revenue) —
  company, old → new value, source article URL, timestamp, capped at 500 entries each. Read
  via `src/lib/valuationAuditLog.ts` (`getValuationAuditLog`, `getRevenueAuditLog`, Blob-first/
  local-fallback) and rendered on the company page by `ValuationUpdates.tsx`, right under the
  price-summary card — every entry links back to the exact article that triggered it.
- **Near-miss log:** `valuation-near-misses-log.json` (Blob-only) — a plausible-looking
  valuation mention that failed the sanity gate, so a genuinely-missed update stays visible
  for manual review instead of disappearing. Deduped by `(companyId, sourceUrl)` via
  `dedupeNearMisses` so a recurring stale article doesn't get re-logged every run.

### Clarity price data (99 companies; the UI never says "Clarity")

`Clarity Top 100 – Private Company PPS & Valuation History.xlsx` (repo root, refreshed every two
weeks by the Clarity Valuations bot) → `npm run import:clarity [-- path.xlsx]`
(`scripts/import-clarity.ts`, uses `exceljs`) → `data/clarity.json`, keyed by our company id
(name match + `ALIASES` map in the script; Clarity companies not on the website are skipped).
Read via `src/lib/clarity.ts` (`getClarityCompany`), static: re-run the import and deploy for a
new export. For a company in that file, `/companies/[id]` shows:
- **Price (est.)** = Summary "Latest Clarity PPS ($)" (+ "PPS change 1Y" badge); "—" if none (OpenAI).
- **Last Round Valuation** = Summary "Last round valuation ($)" / type / date + "Last round PPS ($)" (from an earlier round when Notes says so); **Total Funding** = "—".
- **Analytics chart** = `PriceHistoryChart.tsx`, every point of "Price History Weekly" (6M/1Y/3Y/All).
- **Efficiency** = "Funding rounds" tab (all Funding Rounds sheet rows/columns, "-" for blanks)
  + Revenue tab; the Yahoo-based "Valuation history" tab and the `ValuationUpdates` panel are hidden.
The 56 export-only companies have no `company-details.json` entry: their About copy lives in
`data/company-about.json` and the page renders from clarity.json alone. `getAllCompanies`/
`getAllCompanyDetails` merge Blob over the local files, so roster additions appear without a
Blob reset. User-visible text must not mention Clarity (labels say "Price").
**Sheet companies (296):** all of the Top 300 except the two "Standard Fund" rows, the duplicate 1X row and the data provider itself.
**Researched prices:** `data/researched-companies.json` also holds prices for the companies the sheet lacks (`priceSources`, first = the one shown: StockAnalysis with its
weekly history, else Caplight, Nasdaq Private Market, or a Hiive/Notice/Forge quote), checked 2026-12-31; `PriceSources.tsx` shows every source and warns when they differ.
Static: refresh by hand. Companies with no reliable price show "—". The same file fills gaps in sheet companies (chart, share count, newer round).
**Companies added from Attio (172, on 2026-12-31):** 40 are in the export (Top 300 sheet) and need only roster + About entries. The other 132 are in
`data/researched-companies.json` (130 since SpaceX and Securitize moved to the listed layout), same shape as clarity.json: rounds researched on the web, each with `sourceUrl`; `note` marks reported or
converted figures. `getClarityCompany` falls back to it, so the export wins once it covers a company. Card valuation = latest known round, "—" when unknown or outdated.
Attio names that differ from ours go in `ALIASES` in `attioBlocks.ts`; everyday-word names need an `AMBIGUOUS` entry in `liveCompanyNews.ts`.
No page uses the Yahoo-based implied price any more (all are in the export or researched). The news cron still updates
`company-details.json`/`companies.json` for every company (the Market Signal grid card uses it).

### Listed companies (real share price)

Anthropic, SpaceX, Netskope, Agility Robotics, Securitize and TAE (owned by Trump Media, DJT). `publicListing` in `data/companies.json` turns a page into
the listed layout: `ListedSummary.tsx`, the share price line, and the rounds in `data/public-rounds.json` (newest first, the listing itself first, each new
one with `sourceUrl`). It wins over clarity.json and company-details, and Blob no longer moves the card's valuation (= the valuation at listing).
`src/lib/stockPrices.ts` reads daily closes from Yahoo hourly, from `since` on; `data/stock-prices.json` (`npm run update:stocks`) is the copy used when Yahoo fails.
`split` divides older private block prices on the chart. When a company lists: add `publicListing` + its rounds, run `update:stocks`, and remove it from the job boards file.

### LinkedIn → Notion outreach sync

`data/linkedin-profiles.json` holds verified LinkedIn URLs (rule: name AND a matching firm/SPV
sponsor/company/role, never guessed): `profiles` (Institutional Holders, keyed `name|firm`),
`spvPeople` (SPV Related Persons, keyed by `personOrEntity` exactly as filed) and `spvEntities`
(LinkedIn company pages for SPV LLCs/LPs/brokers, website only). Unverified rows show a
"Search LinkedIn" link instead (`src/lib/linkedinProfiles.ts`).
`scripts/sync-linkedin-to-notion.ts` (`npm run sync:notion`, `-- --dry-run` to preview) pushes
people (not entities) into the shared Notion "LinkedIn Outreach" database (Person Name, Company,
Firm, Source, LinkedIn URL, Date Added, Status) that a Grok bot reads to schedule LinkedIn
invites. One row per normalized LinkedIn URL: new URL → new row; existing URL → new
Company/Firm/Source values appended. Never deletes, never touches Person Name/Date Added/Status.
Finding new URLs: `npx tsx scripts/find-linkedin-candidates.ts` searches LinkedIn (Keenable API,
`KEENABLE_API_KEY` in `.env.local`, research-only) for every SPV name without a URL and writes
`data/linkedin-candidates.json` (gitignored): `auto` = name match + filing context in the headline,
`review` = needs a human look. Audit `auto` before `--apply`; common names do produce false hits.
Runs via `.github/workflows/sync-linkedin-to-notion.yml` on pushes to main that change
`data/linkedin-profiles.json`. Env: `NOTION_API_KEY`, `NOTION_DATABASE_ID` (the database ID
before `?v=` in the link, not the view ID).

## Phones and zoom

`globals.css` holds the shared rules: `--header-h` (header height per screen size; everything sticky or scrolled to uses it, so change it with the
header), `chip-row` (filter buttons: one swipeable line on phones), `short:` (very low screens: nothing sticks), `roomy:` (side lists that scroll by
themselves) and 16px fields on touch screens (smaller text makes iPhones zoom in). Charts measure their own width so text stays readable, and let the page
scroll under a finger (`touch-pan-y`). Check a change at 390, 768 and 1400 px wide: nothing may be wider than the screen.

## File Map

```
data/
  news-data.json          General News tab feed (local fallback; Blob in prod)
  company-news.json       Per-company news, keyed by company id (local fallback; Blob in prod)
  companies.json           460 companies — valuation/valuationUsd auto-sync (local fallback;
                            Blob in prod); id/name/sector/region/description stay static
  company-about.json       About copy for the 56 export-only companies (no company-details entry)
  company-details.json     original 100 — bootstrap snapshot (local fallback; Blob in prod,
                            auto-updated by valuationSignals/revenueSignals — see above)

  (Blob-only in prod; written locally too when using scripts/fetch-company-news.ts)
  valuation-updates-log.json      Audit trail of auto-applied valuation/funding changes
  valuation-near-misses-log.json  Plausible valuation mentions that failed the sanity gate
  revenue-updates-log.json        Audit trail of auto-applied revenue/ARR changes

sources.config.json        GNews/NYT queries + RSS feeds + keyword/firm/sector/tag rules (News tab only)

src/lib/
  newsFetcher.ts            General News tab fetch + classification logic
  articles.ts               Read path for News tab (Blob → local fallback)
  companyNewsFetcher.ts      Per-company news fetch logic (RSS/GNews/NYT tracks, merge)
  companyNews.ts             Read path for per-company news (Blob → local fallback)
  companies.ts               Static `companies` export + Blob-aware `getAllCompanies()`
  companyDetails.ts          Read path for company details (Blob → local fallback)
  valuationSignals.ts        Extracts + applies valuation/funding signals from article text
  revenueSignals.ts          Extracts + applies ARR/revenue signals, same safety pattern
  valuationAuditLog.ts       Read path for the three audit/near-miss logs above
  pricing.ts                 Implied-price helpers for the valuation chart (carries `source`
                              provenance through PricePoint/YearlyValuationPoint)

src/app/
  page.tsx                   News tab entry (force-dynamic; also loads getAllCompanies())
  companies/[id]/page.tsx    Company detail page (ISR, revalidate hourly)
  api/cron/fetch-news/route.ts           Hourly cron target — News tab
  api/cron/fetch-company-news/route.ts   Daily cron target — news + valuation/revenue signals

scripts/
  fetch-news.ts              Manual local runner — News tab
  fetch-company-news.ts      Manual local runner — per-company news + signal extraction
  sync-linkedin-to-notion.ts Adds new LinkedIn profiles to the shared Notion outreach database
  import-clarity.ts          Clarity Excel export → data/clarity.json (npm run import:clarity)

.github/workflows/
  fetch-news.yml              Hourly trigger → /api/cron/fetch-news
  fetch-company-news.yml      Daily trigger → /api/cron/fetch-company-news

src/components/
  AppShell.tsx                Tab switcher (News / Market Signal), reads ?section= from URL,
                               takes `companies` as a prop (sourced from getAllCompanies())
  NewsFeed.tsx, FilterSidebar.tsx     News tab UI
  CompanyDirectory.tsx, CompanyCard.tsx, SearchInput.tsx   Market Signal tab UI
  CompanyPriceChart.tsx, EfficiencyTabs.tsx                Company detail page charts
  ValuationUpdates.tsx                                     Auto-detected-updates audit panel
  CompanyNewsList.tsx                                      Per-company news list (NEW tag, tags)
```

## Data Flow (top level)

```
GitHub Actions (cron)
   ├─ hourly ──► /api/cron/fetch-news ──► newsFetcher.runFetch ──► Blob: news-data.json ──► News tab
   └─ daily  ──► /api/cron/fetch-company-news
                   ├─► companyNewsFetcher (RSS/GNews/NYT) ──► Blob: company-news.json ──► "Company News" section
                   ├─► valuationSignals (re-scans those same articles, no new API calls)
                   │      ──► Blob: company-details.json ──► Price (est.) / Last Round / funding timeline
                   │      ──► Blob: companies.json (valuationUsd/valuation synced) ──► Market Signal grid card
                   │      ├─► Blob: valuation-updates-log.json (audit trail) ──► ValuationUpdates.tsx
                   │      └─► Blob: valuation-near-misses-log.json (sanity-gate rejects, for review)
                   └─► revenueSignals (same articles again, same safety pattern)
                          ──► Blob: company-details.json (revenue[] appended)
                          └─► Blob: revenue-updates-log.json (audit trail) ──► ValuationUpdates.tsx

Hand-populated bootstrap (no job writes these directly — Blob takes over once the cron does)
   data/companies.json, data/company-details.json ──► id/name/sector/region/description,
      aboutParagraphs, totalFundingUsd stay manual forever; everything else above auto-updates
```

## Env vars (`.env.local`)

`GNEWS_API_KEY`, `NYT_API_KEY` — fetch quotas (GNews: 100 req/day free tier; NYT: free tier,
~13s between requests to stay under rate limit). `BLOB_READ_WRITE_TOKEN` — enables
Vercel Blob reads/writes; without it the app falls back to the local `data/*.json` files.
`ATTIO_API_KEY` — read-only Attio token (Records + Object configuration) for the block dots.
`CRON_SECRET` — Bearer token the cron routes require. `DEPLOYMENT_URL` — used by the GitHub
Actions workflows to know which deployment to hit.
