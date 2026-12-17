/** Small helpers for Polish texts and numbers, shared by the views. */

export const NBSP = " ";

/** 1 982 → "1 982" with a no-break space, so a number never breaks in two */
export function fmt(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/** Polish plural: forms for 1, for 2–4 (but not 12–14), and for the rest */
export function plural(n: number, forms: [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (n === 1) return forms[0];
  if (b >= 2 && b <= 4 && (a < 12 || a > 14)) return forms[1];
  return forms[2];
}

/** 8.5 → "8,5" */
export function num(v: number): string {
  return String(v).replace(".", ",");
}

export function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const DAY_MS = 86_400_000;
const MONTH_SHORT = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
const MONTH_OF = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"];

/** A day as a whole number that grows by one at each local midnight, so days can be compared and subtracted */
export function dayNo(at: number = Date.now()): number {
  const d = new Date(at);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

/** A day number → "27 lis" */
export function dayShort(day: number): string {
  const d = new Date(day * DAY_MS);
  return `${d.getUTCDate()}${NBSP}${MONTH_SHORT[d.getUTCMonth()]}`;
}

/** A day number → "8 listopada" */
export function dayLong(day: number): string {
  const d = new Date(day * DAY_MS);
  return `${d.getUTCDate()} ${MONTH_OF[d.getUTCMonth()]}`;
}

/** A moment → "7:00", "15:30" */
export function hourText(at: number): string {
  const d = new Date(at);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** A moment → "dziś o 15:00", "jutro o 7:00", "wczoraj o 9:30"; further off "8 listopada o 15:00" */
export function whenText(at: number, now: number = Date.now()): string {
  const days = dayNo(at) - dayNo(now);
  const day = days === 0 ? "dziś" : days === 1 ? "jutro" : days === -1 ? "wczoraj" : dayLong(dayNo(at));
  return `${day} o ${hourText(at)}`;
}

/** 4 → "4 lata" */
export function yearsText(n: number): string {
  return `${n} ${plural(n, ["rok", "lata", "lat"])}`;
}

/** True at the widths where a view is one column (the list is the screen, a picked item takes its place) */
export function isNarrow(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 940px)").matches;
}

export function prefersCalm(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const PORTALS: [host: string, name: string][] = [
  ["nofluffjobs.com", "No Fluff Jobs"],
  ["justjoin.it", "JustJoin.it"],
  ["solid.jobs", "solid.jobs"],
];

/** The portal an advert's address belongs to, by its name; an address of none of ours: "portalu" fits every sentence it is used in */
export function portalOf(url: string): string {
  return PORTALS.find(([host]) => url.includes(host))?.[1] ?? "portalu";
}
