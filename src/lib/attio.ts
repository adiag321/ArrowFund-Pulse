// Read-only access to Attio (server only: uses ATTIO_API_KEY). Shared by the block dots and the
// Investors globe. Nothing here writes to Attio.

const API = "https://api.attio.com/v2";
const PAGE_SIZE = 500;
const MORE_PAGES = 5;
const ID_CHUNK = 100;

export type AttioValue = {
  active_from?: string; // when this value was set
  value?: unknown;
  currency_value?: number | string;
  full_name?: string;
  status?: { title?: string };
  option?: { title?: string };
  target_record_id?: string;
  referenced_actor_type?: string; // who created it: "workspace-member", "system" (email sync)...
  locality?: string | null;
  region?: string | null;
  country_code?: string | null;
  email_address?: string;
  phone_number?: string;
  email_domain?: string | null;
  latitude?: string | null;
  longitude?: string | null;
  interacted_at?: string;
};
export type AttioRecord = {
  id: { record_id: string };
  created_at: string;
  web_url?: string;
  values: Record<string, AttioValue[] | undefined>;
};

export const isAttioConfigured = () => !!process.env.ATTIO_API_KEY?.trim();

export async function query(object: string, body: object): Promise<AttioRecord[]> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}/objects/${object}/records/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.ATTIO_API_KEY!.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`Attio ${object} query failed: HTTP ${res.status}`);
    return ((await res.json()) as { data: AttioRecord[] }).data;
  }
}

/** Every record of an object that matches `filter`, oldest first. Pages are read a few at a time; `firstPages` saves round trips on big objects. */
export async function queryAll(object: string, filter?: object, firstPages = 2): Promise<AttioRecord[]> {
  const all: AttioRecord[] = [];
  const page = (offset: number) =>
    query(object, { limit: PAGE_SIZE, offset, sorts: [{ attribute: "created_at", direction: "asc" }], ...(filter && { filter }) });
  for (let offset = 0, batch = firstPages; ; offset += batch * PAGE_SIZE, batch = MORE_PAGES) {
    const pages = await Promise.all(Array.from({ length: batch }, (_, i) => page(offset + i * PAGE_SIZE)));
    all.push(...pages.flat());
    if (pages[batch - 1].length < PAGE_SIZE) return all;
  }
}

export type ListEntry = { parent_record_id: string; entry_values: Record<string, AttioValue[] | undefined> };

/** The entries of an Attio list. Empty (with a warning) while the key may not read lists: it needs the
 *  List Configuration and List Entries read scopes. */
export async function listEntries(list: string): Promise<ListEntry[]> {
  const all: ListEntry[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const res = await fetch(`${API}/lists/${list}/entries/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.ATTIO_API_KEY!.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ limit: PAGE_SIZE, offset }),
      cache: "no-store",
    });
    if (!res.ok) {
      console.warn(`Attio list ${list} not read: HTTP ${res.status}`);
      return all;
    }
    const { data } = (await res.json()) as { data: ListEntry[] };
    all.push(...data);
    if (data.length < PAGE_SIZE) return all;
  }
}

/** Record ids on an Attio list. */
export const listMembers = async (list: string) => new Set((await listEntries(list)).map((e) => e.parent_record_id));

export async function recordsByIds(object: string, ids: Iterable<string>): Promise<AttioRecord[]> {
  const list = [...ids];
  const chunks = Array.from({ length: Math.ceil(list.length / ID_CHUNK) }, (_, i) => list.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK));
  const pages = await Promise.all(chunks.map((chunk) => query(object, { limit: ID_CHUNK, filter: { record_id: { $in: chunk } } })));
  return pages.flat();
}

export async function namesFor(object: "people" | "companies", ids: Set<string>): Promise<Map<string, string>> {
  const pages = await recordsByIds(object, ids);
  const names = new Map<string, string>();
  for (const r of pages) {
    const n = r.values.name?.[0];
    const name = n?.full_name ?? (typeof n?.value === "string" ? n.value : null);
    if (name) names.set(r.id.record_id, name);
  }
  return names;
}

export const text = (r: AttioRecord, slug: string): string | null => {
  const v = r.values[slug]?.[0]?.value;
  return typeof v === "string" && v.trim() ? v.trim() : null;
};
export const refs = (r: AttioRecord, slug: string): string[] =>
  (r.values[slug] ?? []).flatMap((v) => (v.target_record_id ? [v.target_record_id] : []));

