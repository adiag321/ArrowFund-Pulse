import { queryAll } from "@/lib/attio";
import { readStructure } from "@/lib/blockScore";
import type { Block } from "@/types/block";

// One block is often logged several times in Attio: a broker sends it, then someone on our own team posts it again.
// This puts those records together so the Deal Desk shows the block once, under the real source.

/** Same block although the records don't share a price or a contact: found by reading the notes. Attio record ids. */
const SAME_BLOCK: [string, string][] = [
  ["46331e1f-4a79-4f5e-9cd9-434718a9352f", "06e6d49c-ca05-4f09-956c-a59fce9c5955"],
  ["fb6119b2-0188-4adc-94d3-83a1a2769175", "e16260cd-7550-44a9-8bc6-e3cf437f6834"],
  ["aea2add1-33ef-4eb8-9857-6ca50d4d5fbb", "3a727c42-2712-49ac-8513-37ab845e7e23"],
  ["db698f80-99d5-49da-bddf-9eeb4ee4af20", "29a3d493-b4d2-46ce-b969-0f81c314f72d"],
  ["80016b5f-2a14-440e-a8a1-b78f7674cb33", "9372acb1-79af-4cb6-89df-e0d8cd7628d4"],
];

const SAME_PRICE = 0.005;
const SAME_SIZE = 1.4; // sizes move a little between updates
const clean = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
/** "Jane Doe (Firm) - Company ($5M)" -> "jane doe" */
export const leadOf = (name: string) => clean(name.split(/\s[-–—]\s/)[0]);

/** Names of our own people, from their @arrowfund.co address in Attio (so none are written in this public repo). */
export async function loadTeam(): Promise<(name: string) => boolean> {
  const people = await queryAll("people", { email_addresses: { email_domain: { $eq: "arrowfund.co" } } }, 1);
  const names = new Set(["arrow", "arrow fund", "arrowfund"]);
  for (const p of people) {
    if (p.values.name?.[0]?.full_name) names.add(clean(p.values.name[0].full_name));
    for (const { email_address: email } of p.values.email_addresses ?? []) {
      const [user, domain] = (email ?? "").toLowerCase().split("@");
      if (domain === "arrowfund.co" || user.includes(".")) names.add(user.replace(/\./g, " "));
    }
  }
  return (name) => leadOf(name).split(/\s*[/,&]\s*/).every((part) => names.has(part));
}

type Team = Awaited<ReturnType<typeof loadTeam>>;
const structureOf = (b: Block) => readStructure(b.name)?.label ?? readStructure(b.terms ?? "")?.label ?? null;
const fits = (a: Block, b: Block) => {
  const [s, t] = [structureOf(a), structureOf(b)];
  const sizes = a.sizeUsd && b.sizeUsd ? Math.max(a.sizeUsd, b.sizeUsd) / Math.min(a.sizeUsd, b.sizeUsd) : 1;
  return sizes <= SAME_SIZE && (!s || !t || s === t);
};

function isSame(a: Block, b: Block, isTeam: Team): boolean {
  if (SAME_BLOCK.some((pair) => pair.includes(a.id) && pair.includes(b.id))) return true;
  if (!fits(a, b)) return false;
  const people = (x: Block) => new Set([...(isTeam(x.name) ? [] : [leadOf(x.name)]), ...x.contacts.map((c) => clean(c.name)).filter((n) => !isTeam(n))]);
  const theirs = people(b);
  if (a.pps && b.pps && Math.abs(a.pps / b.pps - 1) < SAME_PRICE && [...people(a)].some((p) => theirs.has(p))) return true;
  // Our price to buyers ("$110.50") written in the source's own notes.
  const quotes = (ours: Block, source: Block) =>
    isTeam(ours.name) && !isTeam(source.name) && !ours.ppsBasis && !!ours.pps && ours.pps % 1 !== 0 && (source.terms ?? "").includes(ours.pps.toFixed(2));
  return quotes(a, b) || quotes(b, a);
}

export type BlockGroup = { block: Block; others: Block[] };

/** Each block once. The record kept is the real source, not our own post; then the fullest one; then the newest. */
export function groupDuplicates(blocks: Block[], isTeam: Team): BlockGroup[] {
  const groups: Block[][] = [];
  for (const b of blocks) {
    const [first, ...more] = groups.filter((g) => g.some((other) => isSame(b, other, isTeam)));
    if (!first) groups.push([b]);
    else {
      first.push(b, ...more.flat());
      for (const g of more) groups.splice(groups.indexOf(g), 1);
    }
  }
  const facts = (b: Block) => [b.pps, b.sizeUsd, structureOf(b), b.contacts[0]].filter(Boolean).length;
  return groups.map((g) => {
    const [block, ...others] = [...g].sort((a, b) => Number(isTeam(a.name)) - Number(isTeam(b.name)) || facts(b) - facts(a) || b.date.localeCompare(a.date));
    return { block, others };
  });
}

/** Blocks a post by our own team may really be: same company, another source, and a price within 3% or (when one has no price) the same size. */
export function maybeSame(ours: Block, all: Block[], isTeam: Team): Block[] {
  return all.filter((b) => {
    if (isTeam(b.name) || !fits(ours, b)) return false;
    return ours.pps && b.pps ? Math.abs(ours.pps / b.pps - 1) <= 0.03 : !!ours.sizeUsd && !!b.sizeUsd;
  });
}
