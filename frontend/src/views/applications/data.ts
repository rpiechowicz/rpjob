/**
 * The applications view's data: the adverts a CV went to and what happened with each since.
 * They are the account's, kept on the server: an application begins when the person says, in the offers, that the
 * CV went out. Every change goes through `saveApplications` or `startApplication`; the account sends it on.
 */

import { getAccount, update } from "@/account";
import { dayNo } from "@/ui/format";
import type { Offer as Advert } from "@/views/offers/data";

/** Today, as a day number (see dayNo): every day of an application is one of these */
export function today(): number {
  return dayNo();
}
/** After this many days without an answer an application counts as quiet */
export const QUIET_DAYS = 14;

/** What the view shows of an advert */
export type Offer = {
  /** Title of the advert */
  t: string;
  /** Company */
  c: string;
  /** Company size */
  sz: string;
  /** Match with the CV, 0–10 */
  s: number;
  /** zdalnie / hybrydowo / stacjonarnie */
  mode: string;
  /** Seniority */
  lv: string;
  /** The advert at its source */
  u: string;
  /** The first pay band: the full amount with its terms (for the sheet), and the short one (for a row). Null when the advert gives none */
  pay: { full: string; terms: string; short: string; shortTerms: string } | null;
};

export type Closed = "rejected" | "withdrawn" | "accepted" | "declined";

/** One line of an application's history: the day, what happened, a word more */
export type AppEvent = [day: number, what: string, note: string];

export type Application = {
  id: string;
  offer: Offer;
  /** 0 sent, 1 in talks, 2 an offer */
  reach: 0 | 1 | 2;
  /** The day each stage was reached (0: not yet) */
  d: [number, number, number];
  /** How it ended, if it did, and the day */
  closed?: Closed | "";
  dc?: number;
  /** In talks: what comes next, its date as typed, and the date's short form for the list */
  next?: string;
  term?: string;
  short?: string;
  /** With an offer: until when to answer */
  when?: string;
  /** Private note */
  note: string;
  /** History, newest first */
  ev: AppEvent[];
};

const OFFERS = {
  scalo: {
    t: "Senior Fullstack Developer (Python + React)", c: "Scalo", sz: "500–999 osób", s: 8.5, mode: "zdalnie", lv: "Senior",
    u: "https://nofluffjobs.com/pl/job/senior-fullstack-developer-python-react-scalo-lower-silesian-1",
    pay: { full: "25 200 – 26 880 zł", terms: "netto miesięcznie · B2B", short: "25,2–26,9 tys.", shortTerms: "zł netto · B2B" },
  },
  jet: {
    t: "Senior Software Engineer, Recruiting Tech", c: "JetBridge", sz: "10–49 osób", s: 8.8, mode: "zdalnie", lv: "Senior",
    u: "https://nofluffjobs.com/pl/job/senior-software-engineer-recruiting-tech-jetbridge-lower-silesian",
    pay: { full: "4 000 – 4 500 USD", terms: "netto / mies. · B2B", short: "4 tys.–4,5 tys.", shortTerms: "USD / mies. · B2B" },
  },
  braver: {
    t: "Full-Stack Engineer (React/Node.js) – Media & AdTech", c: "Braver IT", sz: "10–49 osób", s: 10, mode: "zdalnie", lv: "Senior",
    u: "https://nofluffjobs.com/pl/job/full-stack-engineer-react-node-js-media-adtech-braver-it-krakow",
    pay: { full: "23 500 – 33 500 zł", terms: "netto miesięcznie · B2B", short: "23,5–33,5 tys.", shortTerms: "zł netto · B2B" },
  },
  verita: {
    t: "Fullstack Developer (React, Node.js)", c: "Verita HR", sz: "250–499 osób", s: 8.2, mode: "hybrydowo", lv: "Senior",
    u: "https://nofluffjobs.com/pl/job/fullstack-developer-react-node-js-verita-hr-krakow",
    pay: { full: "26 000 – 29 000 zł", terms: "netto miesięcznie · B2B", short: "26–29 tys.", shortTerms: "zł netto · B2B" },
  },
  link: {
    t: "Senior Fullstack Nodejs Engineer", c: "Link Group", sz: "ponad 40 osób", s: 8.5, mode: "hybrydowo", lv: "Senior",
    u: "https://nofluffjobs.com/pl/job/senior-fullstack-nodejs-engineer-link-group-krakow",
    pay: { full: "21 840 – 27 720 zł", terms: "netto miesięcznie · B2B", short: "21,8–27,7 tys.", shortTerms: "zł netto · B2B" },
  },
  apollo: {
    t: "Senior Fullstack Engineer (L6, FE-heavy) - 100% remote", c: "Apollo.io", sz: "ponad 800 osób", s: 8.3, mode: "zdalnie", lv: "Senior",
    u: "https://nofluffjobs.com/pl/job/senior-fullstack-engineer-l6-fe-heavy-100-remote-apollo-io-lower-silesian",
    pay: { full: "30 000 – 38 000 zł", terms: "brutto miesięcznie · UoP", short: "30–38 tys.", shortTerms: "zł brutto · UoP" },
  },
  antal: {
    t: "Fullstack Engineer", c: "Antal", sz: "ponad 40 osób", s: 7.8, mode: "hybrydowo", lv: "Senior",
    u: "https://nofluffjobs.com/pl/job/fullstack-engineer-antal-krakow-5",
    pay: { full: "30 240 – 33 600 zł", terms: "netto miesięcznie · B2B", short: "30,2–33,6 tys.", shortTerms: "zł netto · B2B" },
  },
  scalo2: {
    t: "Senior Frontend Engineer (React)", c: "Scalo", sz: "500–999 osób", s: 8.3, mode: "zdalnie", lv: "Senior",
    u: "https://nofluffjobs.com/pl/job/senior-frontend-engineer-react-scalo-wroclaw",
    pay: { full: "21 840 – 23 520 zł", terms: "netto miesięcznie · B2B", short: "21,8–23,5 tys.", shortTerms: "zł netto · B2B" },
  },
} satisfies Record<string, Offer>;

// The board's sample, for the sample account (/demo). Its days are days of November, and its "today" is the 27th.
// Each application's id is its advert's
const SAMPLE_TODAY = 27;
const SAMPLE: Application[] = [
  {
    id: "1028", offer: OFFERS.scalo, reach: 2, d: [12, 17, 25], when: "Masz czas do pt. 4 grudnia.", short: "do 4 gru",
    note: "Propozycja: 24 500 zł netto na B2B, start w styczniu. Dopytać o płatne dni wolne.",
    ev: [[25, "Oferta od firmy", "24 500 zł netto na B2B, start w styczniu"], [20, "Rozmowa techniczna", ""], [17, "Rozmowa z rekruterem", ""], [14, "Odezwali się", ""], [12, "CV wysłane", ""]],
  },
  {
    id: "145", offer: OFFERS.jet, reach: 1, d: [17, 21, 0], next: "Rozmowa techniczna", term: "wt. 1 gru, 11:00", short: "wt. 1 gru",
    note: "Pytali o Node i kolejki. Widełki potwierdzone na pierwszej rozmowie.",
    ev: [[21, "Rozmowa z rekruterem", "Następna: techniczna, 1 grudnia"], [19, "Odezwali się", ""], [17, "CV wysłane", ""]],
  },
  {
    id: "1254", offer: OFFERS.braver, reach: 1, d: [19, 24, 0], next: "Rozmowa z rekruterem", term: "pon. 30 lis, 15:30", short: "pon. 30 lis",
    note: "",
    ev: [[24, "Odezwali się", "Zaproszenie na rozmowę 30 listopada"], [19, "CV wysłane", ""]],
  },
  { id: "252", offer: OFFERS.verita, reach: 0, d: [25, 0, 0], note: "", ev: [[25, "CV wysłane", ""]] },
  { id: "151", offer: OFFERS.link, reach: 0, d: [23, 0, 0], note: "", ev: [[23, "CV wysłane", ""]] },
  { id: "1031", offer: OFFERS.apollo, reach: 0, d: [10, 0, 0], note: "", ev: [[10, "CV wysłane", ""]] },
  {
    id: "217", offer: OFFERS.antal, reach: 0, d: [11, 0, 0], closed: "rejected", dc: 18, note: "",
    ev: [[18, "Odmowa", "Mailem, bez uzasadnienia"], [11, "CV wysłane", ""]],
  },
  {
    id: "624", offer: OFFERS.scalo2, reach: 1, d: [13, 16, 0], closed: "withdrawn", dc: 17, note: "Rola czysto frontendowa, a szukam fullstacku.",
    ev: [[17, "Rezygnujesz", ""], [16, "Odezwali się", ""], [13, "CV wysłane", ""]],
  },
];

/** A copy that can be changed without touching the one it came from (an undo keeps the old one) */
export function copyApp(a: Application): Application {
  return { ...a, d: [...a.d], ev: [...a.ev] };
}

/** The sample's applications with their days moved so that the sample's "today" is today (the sample account) */
export function sampleApplications(): Application[] {
  const shift = today() - SAMPLE_TODAY;
  const at = (d: number) => (d ? d + shift : 0);
  return SAMPLE.map((a) => ({ ...a, d: [at(a.d[0]), at(a.d[1]), at(a.d[2])], dc: a.dc ? at(a.dc) : a.dc, ev: a.ev.map(([d, what, note]): AppEvent => [at(d), what, note]) }));
}

/** The applications of the signed-in person; none before any CV was sent */
export function loadApplications(): Application[] {
  return (getAccount()?.applications ?? []).map(copyApp);
}

export function saveApplications(list: Application[]): void {
  update({ applications: list });
}

/** The day the CV went to an advert, or null when none did */
export function sentOn(advertId: number): number | null {
  return getAccount()?.applications.find((a) => a.id === String(advertId))?.d[0] ?? null;
}

/** The person says the CV went to this advert: from today it has its sheet */
export function startApplication(o: Advert): void {
  const list = getAccount()?.applications ?? [];
  if (list.some((a) => a.id === String(o.id))) return;
  const pay = o.pay[0];
  const day = today();
  const offer: Offer = { t: o.t, c: o.c, sz: o.sz, s: o.s, mode: o.mode, lv: o.lv, u: o.u, pay: pay ? { full: pay[0], terms: pay[1], short: pay[3], shortTerms: pay[4] } : null };
  update({ applications: [{ id: String(o.id), offer, reach: 0, d: [day, 0, 0], note: "", ev: [[day, "CV wysłane", ""]] }, ...list] });
}
