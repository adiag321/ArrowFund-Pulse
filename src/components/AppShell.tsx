"use client";

import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import type { Company } from "@/types/company";
import { CompanyDirectory } from "./CompanyDirectory";
import { DealDeskView } from "./DealDeskView";
import { InvestorsView } from "./InvestorsView";
import { NetworkView } from "./NetworkView";
import { SignalsView } from "./SignalsView";
import { ThemeToggle } from "./ThemeToggle";
import { formatDate } from "@/lib/pricing";

// Loaded only when opened: it carries the whole list of people.
const OutreachView = dynamic(() => import("./OutreachView").then((m) => m.OutreachView));

const SECTIONS = [
  { id: "signals", label: "Market Signals", short: "Signals" },
  { id: "market-signal", label: "Companies", short: "Companies" },
  { id: "investors", label: "Investors", short: "Investors" },
  { id: "network", label: "Our Network", short: "Network" },
  { id: "deal-desk", label: "Deal Desk", short: "Deal Desk" },
  { id: "outreach", label: "Outreach", short: "Outreach" },
] as const;
const INTERNAL = new Set<string>(["investors", "network", "deal-desk", "outreach"]); // these show names from Attio

type SectionId = (typeof SECTIONS)[number]["id"];

export function AppShell({
  companies,
  pricesAsOf,
  showInvestors,
}: {
  companies: Company[];
  pricesAsOf: string; // newest price date in the data
  showInvestors: boolean; // off without an Attio key, or when switched off
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // The active tab lives in the URL (?section=market-signal), not component state — so
  // following a Link back from a company detail page (which sets this query param) lands
  // on the tab the user actually came from, instead of always resetting to the first tab.
  const sections = SECTIONS.filter((s) => showInvestors || !INTERNAL.has(s.id));
  const activeSection: SectionId = sections.find((s) => s.id === searchParams.get("section"))?.id ?? "signals";

  const selectSection = (id: SectionId) => {
    router.replace(id === "signals" ? "/" : `/?section=${id}`, { scroll: false });
  };

  // On a narrow phone the tabs are a line to swipe: keep the open one in view.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const tab = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (nav.current && tab) nav.current.scrollLeft = tab.offsetLeft - (nav.current.clientWidth - tab.offsetWidth) / 2;
  }, [activeSection]);

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 short:static border-b border-zinc-200 bg-background/90 backdrop-blur dark:border-zinc-800">
        {/* Below lg the two columns dissolve: brand and toggle on one line, the tabs under it (phone) or between them (tablet). */}
        <div className="flex h-(--header-h) flex-wrap content-center items-center justify-between gap-x-4 gap-y-1 px-6 short:h-auto short:py-2 sm:px-10 md:flex-nowrap lg:px-16">
          <div className="contents flex-col items-start gap-2.5 lg:flex">
            <div className="flex shrink-0 items-center gap-3 whitespace-nowrap">
              <span className="h-2.5 w-2.5 rounded-full bg-accent" />
              <span className="font-heading text-xl font-bold uppercase leading-none tracking-tight text-foreground lg:text-3xl">
                ArrowFund <span className="text-zinc-400 dark:text-zinc-600">Pulse</span>
              </span>
            </div>
            <p className="hidden text-sm text-zinc-500 lg:block dark:text-zinc-400">
              Real-time intelligence on private equity & venture capital deals.
            </p>
          </div>
          <div className="contents flex-col items-end gap-2.5 lg:flex">
            <div className="flex shrink-0 items-center gap-3 md:order-2 lg:order-none">
              <span className="hidden items-center gap-1.5 rounded-full border border-zinc-300 px-3 py-1 font-mono text-[11px] uppercase tracking-wide text-zinc-500 lg:inline-flex dark:border-zinc-700 dark:text-zinc-400">
                <span className={`h-1.5 w-1.5 rounded-full ${activeSection !== "market-signal" ? "bg-accent" : "bg-zinc-400 dark:bg-zinc-600"}`} />
                {activeSection === "signals" ? "Live · Updated Hourly" : INTERNAL.has(activeSection) ? "Live from Attio" : `Prices updated · ${formatDate(pricesAsOf)}`}
              </span>
              <ThemeToggle />
            </div>
            <nav ref={nav} className="relative flex w-full items-center justify-between gap-x-2.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] md:order-1 md:ml-auto md:w-auto md:min-w-0 md:gap-x-2 lg:gap-x-5 lg:order-none lg:ml-0">
              {sections.map((section) => (
                <button
                  key={section.id}
                  onClick={() => selectSection(section.id)}
                  aria-current={activeSection === section.id ? "page" : undefined}
                  className={`cursor-pointer border-b-2 pt-2 pb-1 text-[13px] md:text-sm lg:pt-0 lg:pb-0.5 transition-colors ${
                    activeSection === section.id
                      ? "border-foreground font-semibold text-foreground"
                      : "border-transparent font-medium text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:text-zinc-400 dark:hover:border-zinc-500"
                  }`}
                >
                  <span className="lg:hidden">{section.short}</span>
                  <span className="hidden lg:inline">{section.label}</span>
                </button>
              ))}
            </nav>
          </div>
        </div>
      </header>
      <main className="bg-background">
        {activeSection === "investors" ? (
          <InvestorsView />
        ) : activeSection === "network" ? (
          <NetworkView />
        ) : activeSection === "deal-desk" ? (
          <DealDeskView />
        ) : activeSection === "outreach" ? (
          <OutreachView />
        ) : activeSection === "signals" ? (
          <SignalsView />
        ) : (
          <CompanyDirectory companies={companies} />
        )}
      </main>
    </div>
  );
}
