"use client";

import type { CSSProperties } from "react";
import { initials } from "@/components/OutreachParts";
import type { OutreachGroup } from "@/types/outreach";

/** How well we know a firm: 0 = in touch lately, 1 = known, 2 = no contact yet. */
export type Tier = 0 | 1 | 2;
export type HeatFirm = { id: string; name: string; group: OutreachGroup; logo: boolean; tier: Tier; known: number; dimmed: boolean };
export type HeatGroup = { id: OutreachGroup; label: string; short: string; color: string };

const mix = (color: string, percent: number) => `color-mix(in oklab, ${color} ${percent}%, var(--background))`;
// The better we know a firm, the stronger its group's colour.
const HEAT: Record<Tier, [light: number, dark: number]> = { 0: [100, 100], 1: [45, 62], 2: [18, 30] };
/** Goes with the class `heat`: dark mode needs more colour than light mode. */
const heat = (color: string, [light, dark]: [number, number]) => ({ "--l": mix(color, light), "--d": mix(color, dark) }) as CSSProperties;
const HEAT_CLASS = "bg-(--l) dark:bg-(--d)";

const SHORT: Record<string, string> = {
  "capital-group": "Capital Group", "portfolio-advisors": "Portfolio Advisors", "general-catalyst": "General Catalyst", "bain-capital": "Bain Capital", "b-capital": "B Capital", "w-capital": "W Capital",
  "comcast-ventures": "Comcast", "sapphire-partners": "Sapphire", qia: "QIA", bny: "BNY", nea: "NEA", "legal-general": "L&G", a16z: "a16z", usv: "USV", mvp: "Manhattan Venture",
  amazon: "Amazon", "bank-of-america": "BofA", "founders-circle": "Founders Circle", "founders-fund": "Founders Fund", "lead-edge": "Lead Edge", lockheed: "Lockheed Martin", "dell-capital": "Dell", premji: "Premji Invest",
  "partners-group": "Partners Group", "137-ventures": "137 Ventures", "industry-ventures": "Industry Ventures", "leonard-green": "Leonard Green", softbank: "SoftBank", d1: "D1 Capital", "g2-venture": "G2 Venture", "bmw-i-ventures": "BMW",
  "tao-capital": "Tao Capital", slow: "Slow Ventures", craft: "Craft Ventures", pear: "Pear VC", summit: "Summit Partners", foundation: "Foundation Capital", "index-ventures": "Index Ventures",
  "partners-capital": "Partners Capital", "blockchain-capital": "Blockchain Capital", "alumni-ventures": "Alumni Ventures", tribe: "Tribe Capital", molten: "Molten Ventures", mucker: "Mucker Capital", portage: "Portage Ventures", "1789-capital": "1789 Capital",
  alliancebernstein: "Alliance Bernstein", alti: "AlTi Tiedemann", setter: "Setter Capital", rothschild: "Rothschild", citizens: "Citizens", wedbush: "Wedbush", galaxy: "Galaxy Ventures", "ap-moller": "A.P. Moller",
};
/** Without "Capital Partners" and the like, so it fits on a tile. */
const shortName = (f: HeatFirm) => {
  const name = f.name.replace(/ \(.*| \/.*/, "");
  const cut = name.replace(/( (Capital|Venture|Ventures|Partners|Management|Investments?|Group|International|Advisors|Asset|Equity|VC|Fund|Technologies))+$/, "");
  return SHORT[f.id] ?? (cut.length > 2 ? cut : name);
};

export function FirmLogo({ firm, color, size }: { firm: { id: string; name: string; logo?: boolean }; color: string; size: number }) {
  const box = { width: size, height: size };
  if (firm.logo)
    // eslint-disable-next-line @next/next/no-img-element -- small local icons
    return <img src={`/logos/${firm.id}.png`} alt="" loading="lazy" style={box} className="shrink-0 rounded-lg bg-white object-contain p-0.5 shadow-sm" />;
  return (
    <span aria-hidden style={{ ...box, color }} className="flex shrink-0 items-center justify-center rounded-lg bg-white text-xs font-bold shadow-sm">
      {initials(firm.name.replace(/ \(.*| \/.*/, ""))}
    </span>
  );
}

function Tile({ firm: f, color, selected, onSelect }: { firm: HeatFirm; color: string; selected: boolean; onSelect: () => void }) {
  const hot = f.tier === 0;
  const status = hot ? "in touch" : f.tier === 1 ? "known" : "no contact yet";
  return (
    <button
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${f.name}, ${status}${f.known ? `, we know ${f.known}` : ""}`}
      title={f.name}
      style={{ ...heat(color, HEAT[f.tier]), ...(selected && { outline: "3px solid var(--foreground)", outlineOffset: 2 }) }}
      className={`${HEAT_CLASS} flex h-[5.25rem] min-w-0 cursor-pointer rounded-xl p-2 transition duration-200 hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transform-none ${
        hot ? "col-span-2 items-center gap-2.5 text-left text-white" : "flex-col items-center justify-center gap-1 text-center text-foreground"
      } ${f.dimmed ? "opacity-20" : ""}`}
    >
      <FirmLogo firm={f} color={color} size={hot ? 44 : f.known ? 26 : 32} />
      <span className="min-w-0 max-w-full">
        <span className={`line-clamp-2 break-words font-semibold leading-tight ${hot ? "text-sm" : "text-[11px]"}`}>{shortName(f)}</span>
        {f.known > 0 && <span className={`mt-0.5 block ${hot ? "text-xs" : "text-[10px] leading-none"}`}>{f.known} known</span>}
      </span>
    </button>
  );
}

/** Every firm as a tile, in its group's colour: the stronger the colour, the better we know the firm. */
export function OutreachHeatMap({ firms, groups, selectedId, onSelect }: { firms: HeatFirm[]; groups: HeatGroup[]; selectedId: string | null; onSelect: (id: string) => void }) {
  return (
    <div className="gap-4 xl:columns-2">
      {groups.map(({ id, label, color }) => {
        const here = firms.filter((f) => f.group === id).sort((a, b) => a.tier - b.tier || b.known - a.known);
        const hot = here.filter((f) => f.tier === 0).length;
        return (
          <section key={id} aria-label={label} className={`mb-4 break-inside-avoid overflow-hidden rounded-2xl ${HEAT_CLASS}`} style={heat(color, [7, 13])}>
            <header className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-white" style={{ backgroundColor: color }}>
              <h2 className="font-heading text-sm font-semibold">{label}</h2>
              <span className="shrink-0 text-xs">
                {here.length} firms{hot > 0 && ` · ${hot} in touch`}
              </span>
            </header>
            <div className="grid grid-flow-row-dense grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-1.5 p-2.5">
              {here.map((f) => (
                <Tile key={f.id} firm={f} color={color} selected={f.id === selectedId} onSelect={() => onSelect(f.id)} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function HeatLegend() {
  const color = "#2563eb";
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
      {([[0, "In touch (last 90 days)"], [1, "Known, or connected on LinkedIn"], [2, "No contact yet"]] as [Tier, string][]).map(([tier, text]) => (
        <li key={tier} className="flex items-center gap-1.5">
          <span aria-hidden className={`h-3 w-6 rounded ${HEAT_CLASS}`} style={heat(color, HEAT[tier])} />
          {text}
        </li>
      ))}
    </ul>
  );
}
