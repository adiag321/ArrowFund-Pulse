import Link from "next/link";
import { notFound } from "next/navigation";
import { companies } from "@/lib/companies";
import { getCompanyDetail } from "@/lib/companyDetails";
import { getCompanyNews } from "@/lib/companyNews";
import { isAboutCompany } from "@/lib/liveCompanyNews";
import { CompanyPriceChart } from "@/components/CompanyPriceChart";
import { BlocksPriceChart } from "@/components/BlocksPriceChart";
import { getClarityCompany, formatPps, formatPct } from "@/lib/clarity";
import companyAbout from "../../../../data/company-about.json";
import { EfficiencyTabs } from "@/components/EfficiencyTabs";
import { SpvInvestorChart } from "@/components/SpvInvestorChart";
import { SpvRelatedPersonsTable } from "@/components/SpvRelatedPersonsTable";
import { InstitutionalHoldersTable } from "@/components/InstitutionalHoldersTable";
import { CompanyNewsList } from "@/components/CompanyNewsList";
import { ValuationUpdates } from "@/components/ValuationUpdates";
import { ThemeToggle } from "@/components/ThemeToggle";
import { buildPricePoints, computeOneYearChange, formatPrice, formatCompactUsd, formatDate, SHARES_OUTSTANDING } from "@/lib/pricing";
import { getValuationAuditLog, getRevenueAuditLog } from "@/lib/valuationAuditLog";

// ISR, not fully static: company news is refreshed by a scheduled job independent of
// deploys (see /api/cron/fetch-company-news), so pages need to pick up new data without
// a rebuild. Matches the "Live · Updated Hourly" cadence shown in the app header.
export const revalidate = 3600;

export async function generateStaticParams() {
  return companies.map((c) => ({ id: c.id }));
}

export default async function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const company = companies.find((c) => c.id === id);
  if (!company) notFound();
  const listing = company.publicListing;

  const detail = await getCompanyDetail(id);
  // Once a company has IPO'd its chart is pre-IPO only: the news cron keeps moving the consensus
  // valuation after the listing, so anything dated on/after the IPO pricing is left out.
  const isPreIpo = (iso: string) => !listing || iso.slice(0, 10) < listing.pricedOn;
  const chartRounds = detail?.fundingRounds.filter((r) => isPreIpo(r.date)) ?? [];
  const showConsensus = !!detail && (isPreIpo(detail.consensusAsOf) || chartRounds.length === 0);
  // Companies in the Clarity export (data/clarity.json) use Clarity's price, last round,
  // weekly price chart and funding table; everyone else keeps the Yahoo-based figures.
  const clarity = getClarityCompany(id);
  // About copy for companies added from the price export (no company-details.json entry).
  const aboutParagraphs = detail?.aboutParagraphs ?? (companyAbout as Record<string, string[]>)[id] ?? [];
  const news = (await getCompanyNews(id)).filter((a) => isAboutCompany(a.title, company.id, company.name));
  const valuationUpdates = await getValuationAuditLog(id);
  const revenueUpdates = await getRevenueAuditLog(id);

  // "Last updated" reflects whichever is more recent: the static valuation/funding snapshot
  // (detail.consensusAsOf, bumped when that data is re-researched) or the newest news article
  // this company has had fetched (article.fetchedAt, bumped by the hourly/daily cron jobs) —
  // so the label actually moves when either new valuation info or new news comes in.
  const latestNewsFetchedAt = news.reduce<string | null>(
    (latest, a) => (!latest || a.fetchedAt > latest ? a.fetchedAt : latest),
    null
  );
  const lastUpdatedIso = [latestNewsFetchedAt, detail?.consensusAsOf, clarity?.ppsAsOf].reduce<string | null>(
    (latest, iso) => (iso && (!latest || new Date(iso).getTime() > new Date(latest).getTime()) ? iso : latest),
    null
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-background/90 backdrop-blur dark:border-zinc-800">
        <div className="flex items-center justify-between px-6 py-5 sm:px-10 lg:px-16">
          <Link href="/" className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-accent" />
            <span className="font-heading text-xl font-bold uppercase leading-none tracking-tight text-foreground">
              ArrowFund <span className="text-zinc-400 dark:text-zinc-600">Pulse</span>
            </span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="px-6 py-8 sm:px-10 lg:px-16">
        <Link href="/?section=market-signal" className="mb-6 inline-block text-sm text-zinc-500 hover:text-accent dark:text-zinc-400">
          ← Back to Companies
        </Link>

        {/* Header */}
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-zinc-300 font-heading text-2xl font-bold text-foreground dark:border-zinc-700">
            {company.name.charAt(0).toUpperCase()}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="font-heading text-2xl font-bold text-foreground">{company.name} Stock Price, Valuation &amp; IPO</h1>
              {listing && (
                <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-accent">
                  Public
                </span>
              )}
            </div>
            {lastUpdatedIso && (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Last updated on {formatDate(lastUpdatedIso)}</p>
            )}
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          {listing ? (
            <>
              <span className="font-semibold text-foreground">Public company.</span> {company.name} is publicly traded on{" "}
              {listing.exchange} under the ticker {listing.ticker}, since {formatDate(listing.since)}.
            </>
          ) : (
            <>
              <span className="font-semibold text-foreground">Private company.</span> {company.name} is privately held. Its
              shares are not listed on any public exchange and can only be accessed through private secondary transactions.
            </>
          )}
        </div>

        {!detail && !clarity ? (
          <div className="mt-8 rounded-xl border border-zinc-200 p-6 text-sm text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
            <p>
              <span className="font-medium text-foreground">Region:</span> {company.region} ·{" "}
              <span className="font-medium text-foreground">Industry:</span> {company.sector} ·{" "}
              <span className="font-medium text-foreground">Valuation:</span> {company.valuation}
            </p>
            <p className="mt-3">{company.description}</p>
            <p className="mt-4 text-xs">
              Detailed price, funding, and news data hasn&apos;t been compiled for {company.name} yet.
            </p>
          </div>
        ) : (
          <>
            {/* Price summary */}
            {clarity && (() => {
              const lastRoundCaption = [
                clarity.lastRoundType,
                clarity.lastRoundDate ? formatDate(clarity.lastRoundDate) : null,
                clarity.lastRoundType && clarity.lastRoundValuationUsd === null ? "no valuation listed" : null,
              ]
                .filter(Boolean)
                .join(" · ");
              const change1Y = clarity.ppsChange1Y;
              const stats = [
                {
                  icon: (
                    <polyline points="1 15 8 8 12 12 23 1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  ),
                  label: "Illustrative Price (est.)",
                  value:
                    clarity.latestPpsUsd !== null ? (
                      <>
                        {formatPps(clarity.latestPpsUsd)}{" "}
                        <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400">/ share</span>
                      </>
                    ) : (
                      "—"
                    ),
                  badge:
                    change1Y !== null ? (
                      <span
                        className={`inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
                          change1Y >= 0 ? "bg-accent/10 text-accent" : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                        }`}
                      >
                        {change1Y >= 0 ? "▲" : "▼"} {formatPct(Math.abs(change1Y)).replace("+", "")} · 1Y
                      </span>
                    ) : null,
                  caption:
                    clarity.latestPpsUsd !== null
                      ? `Price${clarity.ppsAsOf ? ` · ${formatDate(clarity.ppsAsOf)}` : ""}`
                      : `No price available for ${company.name}`,
                },
                {
                  icon: (
                    <>
                      <rect x="2" y="7" width="20" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
                      <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" fill="none" stroke="currentColor" strokeWidth="2" />
                    </>
                  ),
                  label: "Last Round Valuation",
                  value: clarity.lastRoundValuationUsd !== null ? formatCompactUsd(clarity.lastRoundValuationUsd) : "—",
                  badge: null,
                  caption: lastRoundCaption || "Not available",
                },
                {
                  icon: (
                    <>
                      <polygon points="12 2 2 7 12 12 22 7 12 2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                      <polyline points="2 17 12 22 22 17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      <polyline points="2 12 12 17 22 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </>
                  ),
                  label: "Total Funding",
                  value: "—",
                  badge: null,
                  caption: "Not available",
                },
              ];
              return (
                <div className="mt-8 overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800">
                  <div className="grid grid-cols-1 divide-y divide-zinc-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0 dark:divide-zinc-800">
                    {stats.map((stat) => (
                      <div key={stat.label} className="flex flex-col gap-2.5 p-6">
                        <div className="flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/10 text-accent">
                            <svg viewBox="0 0 24 24" className="h-4 w-4">
                              {stat.icon}
                            </svg>
                          </span>
                          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                            {stat.label}
                          </p>
                        </div>
                        <p className="font-heading text-3xl font-bold leading-none text-foreground">{stat.value}</p>
                        {stat.badge}
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">{stat.caption}</p>
                      </div>
                    ))}
                  </div>
                  <p className="border-t border-zinc-200 bg-zinc-50 px-6 py-3 text-xs leading-relaxed text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                    The Illustrative Price is a model-derived estimate of price per share from secondary-market activity.
                    It is not an executed trade price or an official valuation. Last Round Valuation is the post-money
                    valuation of the most recent round.
                  </p>
                </div>
              );
            })()}

            {!clarity && detail && (() => {
              const points = buildPricePoints(detail.fundingRounds, detail.consensusValuationUsd, detail.consensusAsOf);
              const { currentPrice, pct } = computeOneYearChange(points);
              const isUp = pct >= 0;
              const stats = [
                {
                  icon: (
                    <polyline points="1 15 8 8 12 12 23 1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  ),
                  label: listing ? "IPO Price" : "Illustrative Price (est.)",
                  value: (
                    <>
                      {listing?.ipoPriceUsd ? formatPps(listing.ipoPriceUsd) : formatPrice(currentPrice)}{" "}
                      <span className="text-sm font-normal text-zinc-500 dark:text-zinc-400">/ share</span>
                    </>
                  ),
                  badge: listing ? null : (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
                        isUp ? "bg-accent/10 text-accent" : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                      }`}
                    >
                      {isUp ? "▲" : "▼"} {Math.abs(pct).toFixed(0)}% · 1Y
                    </span>
                  ),
                  caption: listing
                    ? `${listing.exchange}: ${listing.ticker} · ${formatDate(listing.pricedOn)}`
                    : `Yahoo Finance consensus · ${formatDate(detail.consensusAsOf)}`,
                },
                {
                  icon: (
                    <>
                      <rect x="2" y="7" width="20" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
                      <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" fill="none" stroke="currentColor" strokeWidth="2" />
                    </>
                  ),
                  label: "Last Round Valuation",
                  value: formatCompactUsd(detail.lastRoundValuationUsd),
                  caption: `${detail.lastRoundLabel} · ${formatDate(detail.lastRoundDate)}`,
                },
                {
                  icon: (
                    <>
                      <polygon points="12 2 2 7 12 12 22 7 12 2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                      <polyline points="2 17 12 22 22 17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      <polyline points="2 12 12 17 22 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </>
                  ),
                  label: "Total Funding",
                  value: formatCompactUsd(detail.totalFundingUsd),
                  caption: detail.totalFundingNote,
                },
              ];
              return (
                <div className="mt-8 overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800">
                  <div className="grid grid-cols-1 divide-y divide-zinc-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0 dark:divide-zinc-800">
                    {stats.map((stat) => (
                      <div key={stat.label} className="flex flex-col gap-2.5 p-6">
                        <div className="flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/10 text-accent">
                            <svg viewBox="0 0 24 24" className="h-4 w-4">
                              {stat.icon}
                            </svg>
                          </span>
                          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                            {stat.label}
                          </p>
                        </div>
                        <p className="font-heading text-3xl font-bold leading-none text-foreground">{stat.value}</p>
                        {stat.badge}
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">{stat.caption}</p>
                      </div>
                    ))}
                  </div>
                  <p className="border-t border-zinc-200 bg-zinc-50 px-6 py-3 text-xs leading-relaxed text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                    {listing ? (
                      <>
                        The IPO Price is the price per share set at the initial public offering, not the current share price.
                        Last Round Valuation and Total Funding are from before the IPO.
                      </>
                    ) : (
                      <>
                        The Illustrative Price is based on a separate, more recent consensus valuation (sourced from Yahoo
                        Finance, captured {formatDate(detail.consensusAsOf)}) than the Last Round Valuation above — it can run
                        ahead of or behind the last priced funding round since no new round has priced the company in between.
                      </>
                    )}
                  </p>
                </div>
              );
            })()}

            {/* News-detected valuation changes feed the Yahoo-based figures, so they'd contradict Clarity's. */}
            {!clarity && <ValuationUpdates valuationEntries={valuationUpdates} revenueEntries={revenueUpdates} />}

            {/* About */}
            {aboutParagraphs.length > 0 && (
              <section className="mt-10">
                <h2 className="font-heading text-lg font-bold text-foreground">About {company.name}</h2>
                <div className="mt-3 space-y-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {aboutParagraphs.map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                  {listing && (
                    <p>
                      {company.name} went public on {formatDate(listing.since)}, listing on {listing.exchange} under the ticker{" "}
                      {listing.ticker}{listing.ipoPriceUsd ? ` at an IPO price of ${formatPps(listing.ipoPriceUsd)} per share` : ""}.
                    </p>
                  )}
                </div>
              </section>
            )}

            {/* Analytics */}
            <section className="mt-10">
              <h2 className="font-heading text-lg font-bold text-foreground">Analytics</h2>
              {clarity ? (
                <>
                  <div className="mt-4">
                    <BlocksPriceChart
                      companyId={company.id}
                      companyName={company.name}
                      history={clarity.priceHistory}
                    />
                  </div>
                  {clarity.priceHistory.length > 0 && (
                    <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                      Weekly price (Friday close; the last point is the latest day). A model-derived estimate from
                      secondary-market activity, not an executed trade price. Hover the chart for the price on any week.
                    </p>
                  )}
                </>
              ) : (
                <div className="mt-4">
                  <BlocksPriceChart
                    companyId={company.id}
                    companyName={company.name}
                    history={[]}
                    fallback={
                      detail && (
                        <>
                          <div className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
                            {listing && <h3 className="mb-3 text-sm font-semibold text-foreground">Pre-IPO estimates</h3>}
                            <CompanyPriceChart
                              fundingRounds={chartRounds}
                              consensusValuationUsd={showConsensus ? detail.consensusValuationUsd : null}
                              consensusAsOf={detail.consensusAsOf}
                            />
                          </div>
                          <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                            Implied price (valuation ÷ an assumed {SHARES_OUTSTANDING.toLocaleString("en-US")} shares outstanding), not a
                            real traded price or secondary-market quote. Filled markers are real, publicly reported funding rounds
                            {!showConsensus
                              ? "."
                              : listing
                                ? `; the hollow marker is the consensus valuation as of ${formatDate(detail.consensusAsOf)}.`
                                : "; the hollow marker is today\u2019s consensus valuation."}
                          </p>
                        </>
                      )
                    }
                  />
                </div>
              )}
            </section>

            {/* Efficiency */}
            <section className="mt-10">
              <h2 className="font-heading text-lg font-bold text-foreground">Efficiency</h2>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                Key metrics dynamic — see the performance of {company.name}&apos;s key metrics, based on real market data.
              </p>

              <div className="mt-4">
                <EfficiencyTabs
                  revenue={detail?.revenue ?? []}
                  fundingRounds={detail?.fundingRounds ?? []}
                  consensusValuationUsd={detail?.consensusValuationUsd}
                  consensusAsOf={detail?.consensusAsOf}
                  roundsTable={clarity?.fundingRounds}
                />
              </div>
            </section>

            {/* SPV Investor Breakdown */}
            {detail?.spvFilings && detail.spvFilings.length > 0 && (
              <section className="mt-10">
                <h2 className="font-heading text-lg font-bold text-foreground">SPV Investor Breakdown</h2>
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  Top SPVs by number of investors, from SEC Form D filings holding {company.name}. Filter by filing
                  year to see which SPVs led each year.
                </p>
                <div className="mt-4 rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
                  <SpvInvestorChart filings={detail.spvFilings} />
                </div>
                <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
                  Repeat sponsors with multiple same-structure filings (e.g. Hiive&apos;s Series I-VII, all &quot;a
                  Series of Hiive Anthropic LLC&quot;) are combined into one bar with investor counts summed across
                  filings in the selected year; hover a bar to see the filing count behind it.
                </p>
              </section>
            )}

            {/* SPV Related Persons */}
            {detail?.spvRelatedPersons && detail.spvRelatedPersons.length > 0 && (
              <section className="mt-10">
                <h2 className="font-heading text-lg font-bold text-foreground">SPV Related Persons</h2>
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  People and entities named on {company.name}&apos;s SEC Form D filings — SPV promoters, managers,
                  and signers. Filter by role type or search a name.
                </p>
                <div className="mt-4">
                  <SpvRelatedPersonsTable data={detail.spvRelatedPersons} />
                </div>
              </section>
            )}

            {/* Institutional Holders */}
            {detail?.institutionalHolderPeople && detail.institutionalHolderPeople.length > 0 && (
              <section className="mt-10">
                <h2 className="font-heading text-lg font-bold text-foreground">Institutional Decision-Makers</h2>
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  Portfolio managers at N-PORT mutual funds reporting a position in {company.name}. Filter by firm.
                </p>
                <div className="mt-4">
                  <InstitutionalHoldersTable data={detail.institutionalHolderPeople} />
                </div>
              </section>
            )}

            {/* Company News */}
            <section className="mt-10 pb-12">
              <h2 className="font-heading text-lg font-bold text-foreground">Company News</h2>
              <CompanyNewsList companyId={company.id} companyName={company.name} news={news} />
            </section>
          </>
        )}
      </main>
    </div>
  );
}
