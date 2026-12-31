import { getAllCompanies } from "@/lib/companies";
import { isInvestorsEnabled } from "@/lib/attioInvestors";
import { LATEST_PRICE_DATE } from "@/lib/clarity";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export default async function Home() {
  const companies = await getAllCompanies();
  return <AppShell companies={companies} pricesAsOf={LATEST_PRICE_DATE} showInvestors={isInvestorsEnabled()} />;
}
