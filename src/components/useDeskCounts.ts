"use client";

import { useEffect, useState } from "react";
import type { DeskCounts } from "@/types/dealDesk";

/** Blocks and buyers per company, as the Deal Desk counts them. Empty until loaded, or when it can't be read. */
export function useDeskCounts(): DeskCounts {
  const [counts, setCounts] = useState<DeskCounts>({});
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/deal-desk/counts", { signal: controller.signal });
        if (res.ok) setCounts(await res.json());
      } catch {
        // The page works without them.
      }
    })();
    return () => controller.abort();
  }, []);
  return counts;
}
