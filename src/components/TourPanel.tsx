"use client";

import { TOUR_EVENTS, type TourEvent, type TourStop } from "@/lib/tour2027";

const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });

function EventLine({ event: e, city, note, past, next }: { event: TourEvent; city?: string; note?: string; past: boolean; next: boolean }) {
  return (
    <span className={`flex w-full items-baseline justify-between gap-3 ${past ? "opacity-50" : ""}`}>
      <span className="min-w-0">
        <span className={e.kind === "hosted" ? "font-semibold" : "font-medium text-zinc-600 dark:text-zinc-400"}>{e.name}</span>
        {next && <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">Next</span>}
        <span className="block text-xs text-zinc-500 dark:text-zinc-400">
          {[city && e.venue && e.venue !== city ? `${e.venue}, ${city}` : (city ?? e.venue), e.coHost && "looking for a co-host", e.status, note].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="shrink-0 font-mono text-xs text-zinc-600 dark:text-zinc-400">{e.when}</span>
    </span>
  );
}

const isPast = (e: TourEvent, today: string) => e.end < today;
const nextHosted = (today: string) => TOUR_EVENTS.find(({ event }) => event.kind === "hosted" && !isPast(event, today))?.event;

/** The whole year, month by month. */
export function TourCalendar({ today, countOf, onSelect }: { today: string; countOf: (stopId: string) => number; onSelect: (stopId: string) => void }) {
  const next = nextHosted(today);
  const months = Map.groupBy(TOUR_EVENTS, ({ event }) => MONTH.format(new Date(event.end)));
  return (
    <div className="mt-4">
      {[...months].map(([month, events]) => (
        <section key={month} className="mt-5">
          <h2 className="text-xs font-semibold text-accent">{month}</h2>
          <ul className="mt-1 divide-y divide-zinc-200 dark:divide-zinc-800">
            {events.map(({ stop, event }) => (
              <li key={stop.id + event.name + event.when}>
                <button onClick={() => onSelect(stop.id)} className="w-full py-2.5 text-left text-sm hover:text-accent">
                  <EventLine event={event} city={stop.city} note={`${countOf(stop.id)} people nearby`} past={isPast(event, today)} next={event === next} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** What is planned at one stop. */
export function TourStopEvents({ stop, today }: { stop: TourStop; today: string }) {
  const next = nextHosted(today);
  return (
    <ul className="mt-4 divide-y divide-zinc-200 border-y border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
      {stop.events.map((e) => (
        <li key={e.name + e.when} className="py-2 text-sm">
          <EventLine event={e} past={isPast(e, today)} next={e === next} />
        </li>
      ))}
    </ul>
  );
}
