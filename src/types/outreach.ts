import type { AccessPerson } from "@/types/investor";

export type OutreachGroup = "bank" | "early" | "growth" | "sec" | "buyout" | "fof" | "corp";

export type OutreachPerson = { name: string; title: string; city: string | null; linkedin: string };

/** One firm in data/outreach.json. */
export type OutreachFirm = {
  id: string;
  name: string;
  group: OutreachGroup;
  aum?: string; // assets under management, only for the largest asset managers
  note?: string;
  logo?: true; // public/logos/<id>.png exists
  people: OutreachPerson[]; // most relevant first
};

/** Someone who is already in our Attio. */
export type KnownContact = { name: string; title: string | null; lastContact: string | null; attioUrl: string | null };

/** Someone named on a company page (SEC filings of its SPVs, or a fund that holds it), as on the Investors tab. */
export type AccessContact = Pick<AccessPerson, "id" | "name" | "groups" | "companies" | "linkedin" | "linkedinSearch"> & {
  city: string | null;
  firmIds: string[]; // firms of data/outreach.json whose funds they run
};

export type OutreachContacts = {
  configured: boolean;
  firms: Record<string, KnownContact[]>; // firm id -> people there the team has been in touch with, newest first
  people: Record<string, KnownContact>; // LinkedIn URL of someone on this tab -> the same person in Attio
  access: AccessContact[];
};
