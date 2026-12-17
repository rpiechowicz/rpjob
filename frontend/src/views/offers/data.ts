import { useEffect, useState } from "react";

import { getAccount, getLoosen, getOffers, update, visitNow } from "@/account";
import { api } from "@/server";
import { fmt, hourText, plural, whenText } from "@/ui/format";
import { describe, searchLine } from "@/views/requirements/data";

/**
 * The offers view's data: the adverts the saved search left, best match first (the server's, read into the account
 * when the app opens and after every search), and the marks the person leaves on them (seen, saved, rejected, CV sent).
 */

/** A skill an advert names, with 1 where the CV has it */
export type Skill = [name: string, has: number];
/** One pay line: the amount, its terms, a note (an hourly rate), then the short forms a row of the list prints */
export type Pay = [main: string, sub: string, note: string, short: string, unit: string];
/** A group of the advert's requirements: its name, the items shown, how many more the advert has */
export type Group = [name: string, items: string[], more: number];

export type Offer = {
  id: number;
  /** Title */
  t: string;
  /** Company, its size, 1 when it is a recruitment agency */
  c: string;
  sz: string;
  ag: number;
  /** The score (0–10) and its five parts: required, nice to have, level, pay, work mode */
  s: number;
  parts: number[];
  /** Required and nice-to-have skills */
  mu: Skill[];
  ni: Skill[];
  pay: Pay[];
  /** The top of the pay range in zł; 0 when the advert pays in another currency */
  top: number;
  leave: string;
  mode: string;
  /** Days a week from home, for hybrid work */
  rd: number;
  place: string;
  cities: string[];
  lv: string;
  yrs: number;
  la: string[];
  start: string;
  /** Valid until (text) and the days left */
  exp: string;
  left: number;
  eq: string;
  /** Days since it was put on the portal, the same as text, and 1 when that was in the last day */
  d: number;
  ago: string;
  nw: number;
  g: Group[];
  /** Tasks shown, and how many more the advert has */
  ta: string[];
  tx: number;
  /** A guess at the pay of an advert that names none, from similar adverts: [amount, terms, where from, short amount, short terms, per hour] */
  est: [string, string, string, string, string, string] | null;
  /** The start of the advert's own description, as paragraphs, and whether the advert has more of it */
  de: string[];
  dx: number;
  /** Benefits shown, and how many more */
  be: string[];
  bx: number;
  /** The advert's address */
  u: string;
  /** The portals it is on: [name, address] */
  src: [name: string, url: string][];
  /** What we saw happen to it, in words: since when we have it, a renewal, changes of pay */
  hist: string[];
  /** Its company beyond this advert: its other offers this search finds (how many, the first of them), and the applications already sent there */
  co: { n: number; of: [id: number, title: string, pay: string, mode: string, level: string][]; ap: [title: string, state: string][] };
};

const REQUIREMENT: Record<string, string> = {
  tech: "technologie", role: "rola", level: "poziom", where: "miejsce pracy", pay: "stawka", contract: "rodzaj umowy",
  language: "języki", excluded: "wykluczone technologie",
};

/** "Poluzuj to": the requirement that alone holds back the most adverts, and how many it would let in. None: "" */
export function loosenLine(): { what: string; more: string } | null {
  const top = getLoosen()[0];
  if (!top || !REQUIREMENT[top.key]) return null;
  return { what: REQUIREMENT[top.key], more: `+${fmt(top.more)} ${plural(top.more, ["oferta", "oferty", "ofert"])}` };
}

export { offerById } from "@/account";

/** The offers as they are now, best match first */
export function offersNow(): Offer[] {
  return getOffers();
}

/** When the adverts were last fetched and when they will be next, as the line under the list says it */
export function fetchLine(): string {
  const f = getAccount()?.fetch;
  if (!f || !f.nextAt) return "";
  return f.lastAt ? `Sprawdzone ${whenText(f.lastAt)}, następne o ${hourText(f.nextAt)}.` : `Następne sprawdzenie o ${hourText(f.nextAt)}.`;
}

/** The same, in two parts for the list's end: when the portals were last read, and when they will be next */
export function fetchTimes(): { last: string; next: string } | null {
  const f = getAccount()?.fetch;
  if (!f || !f.nextAt) return null;
  return { last: f.lastAt ? whenText(f.lastAt) : "", next: hourText(f.nextAt) };
}

/** A mail when a matching offer comes: the switch under the list */
export function notifyNow(): boolean {
  return getAccount()?.notify ?? true;
}
export function keepNotify(on: boolean): void {
  if (getAccount() && notifyNow() !== on) update({ notify: on });
}

/** What the saved search asked for, as the line above the list says it */
/** The search as named values, for the panel over the list: only the requirements that are set */
export type SearchFact = { id: "tech" | "role" | "level" | "where" | "pay" | "contract" | "excluded"; k: string; v: string; list?: string[]; all?: boolean };

export function searchFacts(): SearchFact[] {
  const st = getAccount()?.search;
  if (!st) return [];
  const { lines, lvOn, roleOn } = describe(st);
  const out: SearchFact[] = [];
  if (st.techs.length) out.push({ id: "tech", k: "Technologie", v: lines[0].value, list: st.techs, all: st.all });
  if (roleOn.length) out.push({ id: "role", k: "Stanowisko", v: lines[1].value });
  if (lvOn.length) out.push({ id: "level", k: "Poziom", v: lines[2].value });
  out.push({ id: "where", k: "Gdzie", v: lines[3].value });
  if (st.minPay) out.push({ id: "pay", k: "Stawka", v: lines[4].value });
  if (st.contracts.b2b !== st.contracts.uop) out.push({ id: "contract", k: "Umowa", v: lines[5].value });
  if (st.excl.length) out.push({ id: "excluded", k: "Nie chcę", v: lines[7].value, list: st.excl, all: true });
  return out;
}

/** How the application sent to an offer stands, in a word for the list; "" when none was sent */
export function appliedWord(id: number): string {
  const a = getAccount()?.applications.find((x) => x.id === String(id));
  if (!a) return "";
  return a.closed ? "zamknięta" : (["aplikowano", "rozmowa", "oferta"][a.reach] ?? "aplikowano");
}

export function searchLineNow(): string {
  const search = getAccount()?.search;
  return search ? searchLine(search) : "";
}
/** The technologies the search asked for: tinted wherever an advert names them */
export function picked(): string[] {
  return getAccount()?.search?.techs ?? [];
}

/** New: put on the portal in the last day on a first visit, since the last visit on a return */
export function isFresh(o: Offer, back: boolean): boolean {
  return back ? o.d < visitNow().days : !!o.nw;
}

/** 8.5 → "8,5", to one decimal place */
export function score(x: number): string {
  return String(Math.round(x * 10) / 10).replace(".", ",");
}

export function expiry(left: number): string {
  return left <= 0 ? "wygasa dziś" : left === 1 ? "wygasa jutro" : `wygasa za ${left} dni`;
}

/** True when an advert runs out within three days */
export function endsSoon(o: Offer): boolean {
  return o.left != null && o.left <= 3;
}

export type Token = { n: string; cls: string };
/** A technology: plain when the CV has it, tinted when it was searched for, underlined in orange when the CV lacks it */
export function tok(name: string, has: boolean): Token {
  return { n: name, cls: `tk${!has ? " m" : picked().includes(name) ? " p" : ""}` };
}

/* The marks on the offers. They are the account's: a return finds what was read, saved and rejected before. */

type Flags = Record<number, true>;
export type Marks = {
  /** Opened at least once: its row steps back */
  seen: Flags;
  saved: Flags;
  /** Rejected: out of every list */
  gone: Flags;
  /** The user said the CV went out */
  sent: Flags;
  /** Opened in the tab of the new ones since it was last picked: these stay in it until the tab changes */
  held?: Flags;
};

const NO_MARKS: Marks = { seen: {}, saved: {}, gone: {}, sent: {} };

/** The marks as the account has them when the view opens */
export function marksNow(): Marks {
  return getAccount()?.marks ?? NO_MARKS;
}

/** The Offers view owns the marks while it is open (they change together with what it shows) and writes every change through here */
export function saveMarks(next: Marks): void {
  const { seen, saved, gone, sent } = marksNow();
  if (next.seen === seen && next.saved === saved && next.gone === gone && next.sent === sent) return;
  update({ marks: next });
}

/** The list was opened: the next visit counts what is new from now */
export function markOpened(): void {
  update({ seenAt: Date.now() });
}

export type Tab = "all" | "new" | "saved" | "gone";
export type Sort = "match" | "pay" | "new";

/** New and not opened yet (the owner, 2026-12-01: "jak nowe widziałem, to czemu ich nie przerzucisz do normalnych ofert"). The one
 * opened a moment ago keeps its row until the tab changes, so the list does not jump under the hand */
export function isUnread(o: Offer, back: boolean, m: Marks): boolean {
  return isFresh(o, back) && (!m.seen[o.id] || !!m.held?.[o.id]);
}

/** The offers of a tab, in its order (the data comes best match first) */
export function listOf(tab: Tab, sort: Sort, back: boolean, m: Marks): Offer[] {
  // The rejected ones are in no list but their own (the owner, 2026-12-01: "pokaż też odrzucone")
  const list = getOffers().filter((o) =>
    tab === "gone" ? !!m.gone[o.id] : !m.gone[o.id] && (tab === "all" || (tab === "new" ? isUnread(o, back, m) : m.saved[o.id])),
  );
  if (sort === "pay") list.sort((a, b) => b.top - a.top || b.s - a.s);
  else if (sort === "new") list.sort((a, b) => a.d - b.d || b.s - a.s);
  return list;
}

/* The advert's whole description. The list carries only its start (`de`); the open offer asks the server for the rest, once per
   offer, and keeps it for the visit. Until it is in, the start is what the sheet shows. */

const about = new Map<number, string>();
const asking = new Map<number, Promise<string>>();

function loadAbout(id: number): Promise<string> {
  const had = about.get(id);
  if (had !== undefined) return Promise.resolve(had);
  let p = asking.get(id);
  if (!p) {
    p = api
      .get<{ text: string }>(`/offers/${id}/about`)
      .then((r) => {
        about.set(id, r.text);
        return r.text;
      })
      .finally(() => asking.delete(id));
    asking.set(id, p);
  }
  return p;
}

/** The whole description of an offer, once the server has sent it; undefined until then (or when it could not) */
export function useAbout(id: number | undefined): string | undefined {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (id === undefined || about.has(id)) return;
    let live = true;
    loadAbout(id).then(
      () => live && setTick((t) => t + 1),
      () => {
        // No answer: the sheet keeps the start it has, and links to the advert for the rest
      },
    );
    return () => {
      live = false;
    };
  }, [id]);
  return id === undefined ? undefined : about.get(id);
}
