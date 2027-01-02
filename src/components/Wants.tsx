"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { DealDeskData } from "@/types/dealDesk";
import type { Want } from "@/types/investor";

const compactUsd = (n: number) => `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n)}`;
export const blocksText = (n: number) => `${n} ${n === 1 ? "block" : "blocks"}`;
const SHOWN_WANTS = 6;

/** "Wants OpenAI ($5M), Stripe", with the number of blocks we have next to the company */
export function Wants({ label, wants, blocks }: { label: string; wants: Want[]; blocks: Map<string, number> }) {
  const [all, setAll] = useState(false);
  if (wants.length === 0) return null;
  return (
    <p className="mt-1 text-sm text-foreground">
      <span className="text-zinc-500 dark:text-zinc-400">{label}</span>{" "}
      {wants.slice(0, all ? undefined : SHOWN_WANTS).map((w, n) => (
        <span key={w.key}>
          {n > 0 && ", "}
          <span className="font-medium">{w.name}</span>
          {w.sizeUsd !== null && ` (${compactUsd(w.sizeUsd)})`}
          {blocks.has(w.key) && (
            <Link href={dealDeskLink(w.name)} className="ml-1 whitespace-nowrap rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900 hover:underline dark:bg-emerald-950 dark:text-emerald-200">
              we have {blocks.get(w.key)}
            </Link>
          )}
        </span>
      ))}
      {wants.length > SHOWN_WANTS && (
        <button onClick={() => setAll(!all)} className="ml-1.5 cursor-pointer text-xs text-zinc-500 underline underline-offset-4 dark:text-zinc-400">
          {all ? "Show fewer" : `and ${wants.length - SHOWN_WANTS} more`}
        </button>
      )}
    </p>
  );
}
export const dealDeskLink = (company: string) => `/?section=deal-desk&q=${encodeURIComponent(company)}`;

/** Blocks worth offering (not Pass or Closed) by company key. Without an answer the page works, only without the counts. */
export function useBlockCounts(): Map<string, number> {
  const [blocks, setBlocks] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/deal-desk", { signal: controller.signal });
        if (!res.ok) return;
        const counts = new Map<string, number>();
        for (const b of ((await res.json()) as DealDeskData).blocks) if (b.group !== "pass" && b.group !== "closed") counts.set(b.companyKey, (counts.get(b.companyKey) ?? 0) + 1);
        setBlocks(counts);
      } catch {}
    })();
    return () => controller.abort();
  }, []);
  return blocks;
}
