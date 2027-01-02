// Small pieces shared by the two views of the Outreach tab.
import { formatDate } from "@/lib/pricing";
import type { KnownContact } from "@/types/outreach";

export const chip = (on: boolean) =>
  `cursor-pointer rounded-full border px-3 py-1 text-xs font-medium ${
    on
      ? "border-foreground bg-foreground text-background"
      : "border-zinc-300 text-zinc-600 hover:border-zinc-500 hover:text-foreground dark:border-zinc-700 dark:text-zinc-400"
  }`;
export const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const peopleText = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
export const initials = (name: string) => {
  const words = name.replace(/[^\p{L} ]/gu, "").split(" ").filter(Boolean);
  return `${words[0]?.[0] ?? ""}${words.length > 1 ? words[words.length - 1][0] : ""}`.toUpperCase();
};

/** `verified` is false when the link only searches LinkedIn for the name. */
export function Person({ name, href, verified = true, lines, known }: { name: string; href: string; verified?: boolean; lines: string[]; known: KnownContact | undefined }) {
  return (
    <li className="flex min-w-0 gap-3 text-sm">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-xs font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 ${known ? "ring-2 ring-accent ring-offset-2 ring-offset-background" : ""}`} aria-hidden>
        {initials(name)}
      </span>
      <div className="min-w-0">
        <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline decoration-zinc-300 underline-offset-4 hover:decoration-foreground dark:decoration-zinc-700">
          {name}
        </a>
        {!verified && <span className="text-xs text-zinc-500 dark:text-zinc-400"> (search LinkedIn)</span>}
        {lines.map((line) => (
          <span key={line} className="mt-0.5 block break-words text-zinc-600 dark:text-zinc-400">
            {line}
          </span>
        ))}
        {known && (
          <a href={known.attioUrl ?? undefined} target="_blank" rel="noopener noreferrer" className="mt-0.5 block text-xs text-foreground hover:underline">
            {known.lastContact ? `In Attio, last contact ${formatDate(known.lastContact)}` : known.linkedinSince ? `In Attio, connected on LinkedIn since ${formatDate(known.linkedinSince)}` : "In Attio, no contact yet"}
          </a>
        )}
      </div>
    </li>
  );
}
