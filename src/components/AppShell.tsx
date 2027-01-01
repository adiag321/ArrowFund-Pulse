"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import type { Company } from "@/types/company";
import { CompanyDirectory } from "./CompanyDirectory";
import { DealDeskView } from "./DealDeskView";
import { InvestorsView } from "./InvestorsView";
import { SignalsView } from "./SignalsView";
import { ThemeToggle } from "./ThemeToggle";
import { formatDate } from "@/lib/pricing";

// Loaded only when opened: it carries the whole list of people.
const OutreachView = dynamic(() => import("./OutreachView").then((m) => m.OutreachView));

const SECTIONS = [
  { id: "signals", label: "Market Signals" },
  { id: "market-signal", label: "Companies" },
  { id: "investors", label: "Investors" },
  { id: "deal-desk", label: "Deal Desk" },
  { id: "outreach", label: "Outreach" },
] as const;
const INTERNAL = new Set<string>(["investors", "deal-desk", "outreach"]); // these show names from Attio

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

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-background/90 backdrop-blur dark:border-zinc-800">
        <div className="flex flex-wrap items-start justify-between gap-y-4 px-6 py-5 sm:px-10 lg:px-16">
          <div className="flex flex-col items-start gap-2.5">
            <div className="flex items-center gap-3">
              <span className="h-2.5 w-2.5 rounded-full bg-accent" />
              <span className="font-heading text-2xl font-bold uppercase leading-none tracking-tight text-foreground sm:text-3xl">
                ArrowFund <span className="text-zinc-400 dark:text-zinc-600">Pulse</span>
              </span>
            </div>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Real-time intelligence on private equity & venture capital deals.
            </p>
          </div>
          <div className="flex flex-col items-end gap-2.5">
            <div className="flex items-center gap-3">
              <span className="hidden items-center gap-1.5 rounded-full border border-zinc-300 px-3 py-1 font-mono text-[11px] uppercase tracking-wide text-zinc-500 sm:inline-flex dark:border-zinc-700 dark:text-zinc-400">
                <span className={`h-1.5 w-1.5 rounded-full ${activeSection !== "market-signal" ? "bg-accent" : "bg-zinc-400 dark:bg-zinc-600"}`} />
                {activeSection === "signals" ? "Live · Updated Hourly" : INTERNAL.has(activeSection) ? "Live from Attio" : `Prices updated · ${formatDate(pricesAsOf)}`}
              </span>
              <ThemeToggle />
            </div>
            <nav className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {sections.map((section) => (
                <button
                  key={section.id}
                  onClick={() => selectSection(section.id)}
                  className={`cursor-pointer border-b-2 pb-0.5 text-sm transition-colors ${
                    activeSection === section.id
                      ? "border-foreground font-semibold text-foreground"
                      : "border-transparent font-medium text-zinc-500 hover:border-zinc-400 hover:text-foreground dark:text-zinc-400 dark:hover:border-zinc-500"
                  }`}
                >
                  {section.label}
                </button>
              ))}
            </nav>
          </div>
        </div>
      </header>
      <main className="bg-background">
        {activeSection === "investors" ? (
          <InvestorsView />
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
