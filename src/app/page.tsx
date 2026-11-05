import { getArticles } from "@/lib/articles";
import { getAllCompanies } from "@/lib/companies";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [articles, companies] = await Promise.all([getArticles(), getAllCompanies()]);
  return <AppShell articles={articles} companies={companies} />;
}
