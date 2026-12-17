/**
 * The list as a queue laid out in sections (variant F of design/variants/oferty.html, the owner, 2026-12-03: "przenieś F do
 * aplikacji"): what came since the last visit, what was saved, where the CV went, the rest, and the rejected ones folded at the end.
 * Where a row sits is decided when the list is laid out (on opening, a change of the words or the order, "oznacz jako
 * przejrzane"), and when an offer is saved or its CV sent (the owner, 2026-12-03: "dziel tutaj na te nowe / zapisane /
 * wysłane / wygasają / pozostałe"): the row goes to its section at once. Opening an offer does not move it.
 */

import { getAccount } from "@/account";
import { type Application, QUIET_DAYS } from "@/views/applications/data";
import { ago, day, OUT, waited } from "@/views/applications/model";

import { endsSoon, type Marks, type Offer, offersNow, type Sort } from "./data";
import { type Narrow, passes } from "./narrow";

export type SecId = "new" | "saved" | "sent" | "exp" | "rest" | "gone";
export const SECS: SecId[] = ["new", "saved", "sent", "exp", "rest", "gone"];

/** Which section each offer was put in when the list was last laid out (the rejected ones are kept live, not here) */
export type Layout = Record<Exclude<SecId, "gone">, number[]>;

export function sortOf(list: Offer[], sort: Sort): Offer[] {
  if (sort === "pay") list.sort((a, b) => b.top - a.top || b.s - a.s);
  else if (sort === "new") list.sort((a, b) => a.d - b.d || b.s - a.s);
  return list;
}

/** The application sent to an offer, if one was */
export function appOf(id: number): Application | undefined {
  return getAccount()?.applications.find((a) => a.id === String(id));
}

/** Lays the list out: an application counts before new, new before saved; within a section the order picked (sent ones by stage) */
export function layOut(fresh: Record<number, true>, m: Marks, f: Narrow, sort: Sort): Layout {
  const all = sortOf(offersNow().filter((o) => !m.gone[o.id] && passes(o, f)), sort);
  const sent = (o: Offer) => !!m.sent[o.id];
  const open = (o: Offer) => (appOf(o.id)?.closed ? 1 : 0);
  const sentOn = (o: Offer) => appOf(o.id)?.d[0] ?? 0;
  return {
    new: all.filter((o) => !sent(o) && fresh[o.id]).map((o) => o.id),
    saved: all.filter((o) => !sent(o) && !fresh[o.id] && m.saved[o.id]).map((o) => o.id),
    sent: all.filter(sent).sort((a, b) => open(a) - open(b) || sentOn(b) - sentOn(a)).map((o) => o.id),
    // What ends within days and is in none of the above: its own section, so it is not lost among the rest
    exp: all.filter((o) => !sent(o) && !fresh[o.id] && !m.saved[o.id] && endsSoon(o)).map((o) => o.id),
    rest: all.filter((o) => !sent(o) && !fresh[o.id] && !m.saved[o.id] && !endsSoon(o)).map((o) => o.id),
  };
}

/** The rejected offers that pass the words, in the order picked */
export function goneOf(m: Marks, f: Narrow, sort: Sort): number[] {
  return sortOf(offersNow().filter((o) => m.gone[o.id] && passes(o, f)), sort).map((o) => o.id);
}

/** A section's name, and the words a narrow screen leaves out: "Nowe" [od ostatniej wizyty] */
export function sectionName(id: SecId, back: boolean): [name: string, more: string] {
  if (id === "new") return ["Nowe", back ? " od ostatniej wizyty" : " od wczoraj"];
  return [{ saved: "Zapisane", sent: "Wysłane CV", exp: "Wygasają", rest: "Pozostałe", gone: "Odrzucone" }[id], ""];
}
/** The section's name in the sheet's bar: "Nowe · 1 z 4" */
export const SEC_SHORT: Record<SecId, string> = { new: "Nowe", saved: "Zapisane", sent: "Wysłane", exp: "Wygasają", rest: "Pozostałe", gone: "Odrzucone" };

/** What the list says when nothing is left in it: the one section shown is empty, or the words and filters hid everything, or the search found nothing */
export function emptyOf(narrowedNow: boolean, only: SecId | "" = ""): string {
  if (only) return `W części „${SEC_SHORT[only]}” nie ma teraz żadnej oferty${narrowedNow ? " przy tym zawężeniu" : ""}. Wybierz „Wszystkie”, żeby wrócić do całej listy.`;
  return narrowedNow ? "Po tym zawężeniu nic nie zostało. Usuń któreś słowo albo filtr, żeby zobaczyć więcej." : "Żadna oferta nie została. Zmień wymagania, żeby poszukać szerzej.";
}

/** Where an application stands, in a word or two for a row of the list: "CV wysłane 1 gru", "rozmowa pon. 30 lis", "odmowa" */
export function stageLine(a: Application): { text: string; closed: boolean } {
  if (a.closed) return { text: OUT[a.closed][0].toLowerCase(), closed: true };
  if (a.reach === 2) return { text: `oferta${a.short ? ` · ${a.short}` : ""}`, closed: false };
  if (a.reach === 1) return { text: `rozmowa${a.short ? ` ${a.short}` : ""}`, closed: false };
  return { text: `CV wysłane ${day(a.d[0])}`, closed: false };
}

/** The application beside the advert: its stage, when the CV went, what comes next */
export function appFacts(a: Application): { stage: string; sent: string; since: string; next: string; when: string; quiet: boolean } {
  const stage = a.closed ? OUT[a.closed][0] : ["CV wysłane", "Rozmowa", "Oferta"][a.reach];
  const n = waited(a);
  const quiet = !a.closed && !a.reach && n >= QUIET_DAYS;
  const next = a.closed ? "" : a.next || a.when || (quiet ? `Cisza od ponad ${QUIET_DAYS} dni` : a.reach === 0 ? "Czekasz na odpowiedź" : "");
  return { stage, sent: day(a.d[0]), since: ago(n), next, when: a.closed || !a.next ? "" : (a.term ?? ""), quiet };
}

/** An amount with room around its dash (the owner: "zrób większy space pomiędzy kwotami") */
export const air = (t: string) => t.replace(/\s*–\s*/g, "\u00a0–\u00a0");
