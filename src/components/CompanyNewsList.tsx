"use client";

import { useEffect, useState } from "react";
import type { Article } from "@/types/article";
import { RelativeTime } from "./RelativeTime";
import { FullDateTime } from "./FullDateTime";
import { useReadArticles } from "@/lib/useReadArticles";

// Reuses the same read-tracking storage as the News tab (article ids are globally unique
// hashes of their URL), so an article read from either tab shows as read everywhere.
const REFRESH_MS = 60 * 60 * 1000;

// Shows the stored news at once, then replaces it with a live search (at most an hour old), and
// again every hour while the page stays open.
export function CompanyNewsList({ companyId, companyName, news: storedNews }: { companyId: string; companyName: string; news: Article[] }) {
  const [live, setLive] = useState<{ articles: Article[]; checkedAt: string } | null>(null);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch(`/api/company-news/${companyId}`, { signal: controller.signal });
        if (res.ok) setLive(await res.json());
      } catch {
        // keep showing what we have
      } finally {
        if (!controller.signal.aborted) setChecking(false);
      }
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [companyId]);
  const news = live?.articles ?? storedNews;
  const { readIds, markAsRead } = useReadArticles();

  const status = (
    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400" aria-live="polite">
      {live ? <>Updated hourly · last checked <RelativeTime iso={live.checkedAt} /></> : checking ? "Checking for the latest news…" : "Couldn\u2019t check for new articles just now."}
    </p>
  );

  if (news.length === 0) {
    return (
      <>
        {status}
        {!checking && <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">No recent news found for {companyName}.</p>}
      </>
    );
  }

  return (
    <>
    {status}
    <ul className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
      {news.map((article) => {
        const isRead = readIds.has(article.id);
        return (
          <li key={article.id} className={`py-4 ${isRead ? "opacity-50" : ""}`}>
            <div className="mb-1.5 flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              {!isRead && <span className="rounded-full bg-accent px-2 py-0.5 font-bold text-white">New</span>}
              <span>{article.sourceName}</span>
              <span className="text-accent">·</span>
              <RelativeTime iso={article.publishedAt} />
              <span className="normal-case text-zinc-400 dark:text-zinc-500">
                (<FullDateTime iso={article.publishedAt} />)
              </span>
              {article.sector && (
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  {article.sector}
                </span>
              )}
              {article.tags?.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-zinc-300 px-2 py-0.5 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                >
                  {tag}
                </span>
              ))}
              {article.firms?.map((firm) => (
                <span key={firm} className="rounded-full border border-accent/40 px-2 py-0.5 text-accent">
                  {firm}
                </span>
              ))}
            </div>
            <a
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => markAsRead(article.id)}
              className="line-clamp-3 font-heading text-base font-semibold leading-snug text-foreground hover:text-accent"
            >
              {article.title}
            </a>
            {article.summary !== "No summary available." && (
              <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{article.summary}</p>
            )}
          </li>
        );
      })}
    </ul>
    </>
  );
}
