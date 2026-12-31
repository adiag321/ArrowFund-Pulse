import { formatPps } from "@/lib/clarity";
import { formatDate } from "@/lib/pricing";
import type { PriceSource } from "@/types/clarity";

// Prices of the same private share often differ between sites. Past this gap the page says so.
const WIDE_GAP = 1.4;

const SourceLink = ({ source }: { source: PriceSource }) => (
  <a href={source.url} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-accent">
    {source.name}
  </a>
);

/** Where a researched price comes from (the first source is the one shown), and what other sites say. */
export function PriceSources({ sources }: { sources: PriceSource[] }) {
  const [shown, ...others] = sources;
  const prices = sources.map((s) => s.price);
  return (
    <>
      <SourceLink source={shown} /> · {formatDate(shown.date)}
      {others.map((s) => (
        <span key={s.name} className="mt-1 block">
          <SourceLink source={s} />: <span className="font-semibold text-foreground">{formatPps(s.price)}</span> · {formatDate(s.date)}
        </span>
      ))}
      {others.length === 0 && <span className="mt-1 block">Only one source found</span>}
      {Math.max(...prices) > WIDE_GAP * Math.min(...prices) && (
        <span className="mt-1 block">These sources differ a lot, so treat the price as rough.</span>
      )}
    </>
  );
}
