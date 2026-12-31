// Arrow's 2027 tour, from the "2027. Across markets." partner preview. Everything is provisional: edit it here.
// One stop per area: Venice (California) and Beverly Hills events are part of Los Angeles, as the same people are nearby.
import { geoDistance } from "d3-geo";
import type { InvestorPlace } from "@/types/investor";

export type TourEvent = {
  name: string;
  when: string;
  end: string; // last day, YYYY-MM-DD; the last day it could be when the date is not set
  venue?: string; // when it is not simply the stop's city
  kind: "hosted" | "industry"; // our own event | a conference or festival we travel to
  coHost?: boolean; // proposed co-hosting opportunity
  status?: string; // "exploratory", "date not set"...
};
export type TourStop = InvestorPlace & { miles: number; events: TourEvent[] };

export const TOUR: TourStop[] = [
  {
    id: "tour:la", city: "Los Angeles", country: "US", lat: 34.03, lng: -118.4, miles: 50,
    events: [
      { name: "Venice gathering", when: "Jan 7", end: "2027-01-07", venue: "Venice", kind: "hosted" },
      { name: "Venice gathering", when: "Mar 4", end: "2027-03-04", venue: "Venice", kind: "hosted" },
      { name: "The Venice Sessions", when: "Apr 15", end: "2027-04-15", venue: "Venice", kind: "hosted" },
      { name: "Marquee Event with Partners", when: "May 3", end: "2027-05-03", kind: "hosted", coHost: true },
      { name: "Milken Global Conference", when: "May 2–5", end: "2027-05-05", venue: "Beverly Hills", kind: "industry" },
      { name: "Signature Social", when: "May 5", end: "2027-05-05", kind: "hosted" },
      { name: "Venice gathering", when: "Jul 15", end: "2027-07-15", venue: "Venice", kind: "hosted" },
      { name: "The Summer Social", when: "Aug 19", end: "2027-08-19", kind: "hosted" },
      { name: "Sunset Social", when: "Sep 15", end: "2027-09-15", kind: "hosted" },
      { name: "LA Tech Week", when: "Sep 13–19", end: "2027-09-19", kind: "industry" },
      { name: "Friendsgiving with Arrow", when: "Nov 17", end: "2027-11-17", venue: "Venice", kind: "hosted" },
      { name: "Holiday Social", when: "Dec 16", end: "2027-12-16", venue: "Venice", kind: "hosted" },
    ],
  },
  {
    id: "tour:boulder", city: "Boulder", country: "US", lat: 40.01, lng: -105.27, miles: 45,
    events: [
      { name: "Après with Arrow", when: "Jan 22–25", end: "2027-01-25", kind: "hosted", coHost: true, status: "day not set" },
      { name: "Sundance Film Festival", when: "Jan 21–31", end: "2027-01-31", kind: "industry" },
    ],
  },
  {
    id: "tour:sf", city: "San Francisco", country: "US", lat: 37.77, lng: -122.42, miles: 50,
    events: [{ name: "The SF Investor Edit", when: "Feb 11", end: "2027-02-11", kind: "hosted" }],
  },
  {
    id: "tour:miami", city: "Miami", country: "US", lat: 25.76, lng: -80.19, miles: 75,
    events: [
      { name: "iConnections", when: "Feb 22–25", end: "2027-02-25", kind: "industry", status: "exploratory" },
      { name: "Art & Capital", when: "Early Dec", end: "2027-12-10", kind: "hosted", coHost: true, status: "date not set" },
      { name: "Art Basel", when: "Early Dec", end: "2027-12-10", kind: "industry", status: "conditional" },
    ],
  },
  {
    id: "tour:london", city: "London", country: "GB", lat: 51.51, lng: -0.13, miles: 40,
    events: [
      { name: "London Cocktails/Dinner", when: "Mar 9", end: "2027-03-09", kind: "hosted", coHost: true },
      { name: "SuperReturn Secondaries", when: "Mar 9–10", end: "2027-03-10", kind: "industry" },
    ],
  },
  {
    id: "tour:ny", city: "New York", country: "US", lat: 40.71, lng: -74.01, miles: 50,
    events: [
      { name: "Invite-Only Cocktails", when: "Jun 8", end: "2027-06-08", kind: "hosted", coHost: true },
      { name: "NYC Tech Week", when: "Jun 7–13", end: "2027-06-13", kind: "industry" },
      { name: "SuperReturn Secondaries", when: "Nov 2–3", end: "2027-11-03", kind: "industry", status: "exploratory" },
    ],
  },
  {
    id: "tour:hk", city: "Hong Kong", country: "HK", lat: 22.32, lng: 114.17, miles: 40,
    events: [
      { name: "Hong Kong Table", when: "Jun 23", end: "2027-06-23", kind: "hosted", coHost: true },
      { name: "Forum", when: "Jun 23–24", end: "2027-06-24", kind: "industry", status: "tentative" },
    ],
  },
  {
    id: "tour:ibiza", city: "Ibiza", country: "ES", lat: 38.91, lng: 1.43, miles: 30,
    events: [{ name: "Mediterranean Nights", when: "July", end: "2027-07-31", kind: "hosted", coHost: true, status: "date not set" }],
  },
  {
    id: "tour:riviera", city: "Riviera", country: "FR", lat: 43.6, lng: 7.15, miles: 40,
    events: [{ name: "Riviera", when: "July", end: "2027-07-31", kind: "hosted", coHost: true, status: "date not set" }],
  },
  {
    id: "tour:sg", city: "Singapore", country: "SG", lat: 1.35, lng: 103.82, miles: 30,
    events: [
      { name: "Family Office Asia", when: "Sep 29", end: "2027-09-29", kind: "industry" },
      { name: "SuperReturn Asia", when: "Sep 27–30", end: "2027-09-30", kind: "industry" },
      { name: "Investor Salon", when: "Oct 7", end: "2027-10-07", kind: "hosted", coHost: true },
      { name: "Beyond the Grid", when: "Oct 9", end: "2027-10-09", kind: "hosted", coHost: true },
      { name: "Formula 1", when: "Oct 8–10", end: "2027-10-10", kind: "industry" },
    ],
  },
];

/** Every event with its stop, in date order. */
export const TOUR_EVENTS = TOUR.flatMap((stop) => stop.events.map((event) => ({ stop, event }))).sort((a, b) => a.event.end.localeCompare(b.event.end));

const EARTH_MILES = 3959;
export const isNear = (stop: TourStop, p: InvestorPlace) => geoDistance([stop.lng, stop.lat], [p.lng, p.lat]) * EARTH_MILES <= stop.miles;

const QUIET_MS = 90 * 24 * 60 * 60 * 1000;
export const CONTACT = { touch: "In touch", quiet: "Quiet 3+ months", never: "No contact yet" };
export type Contact = keyof typeof CONTACT;
export const contactOf = (lastContacted: string | null, now: number): Contact => (!lastContacted ? "never" : now - Date.parse(lastContacted) > QUIET_MS ? "quiet" : "touch");
