/** What the parts of the view agree on: the stages, the groups of the list, its order, and how days are worded. */
import { dayShort, plural } from "@/ui/format";

import { type Application, type Closed, QUIET_DAYS, today } from "./data";

export type Tab = "open" | "closed";
export type Group = "offer" | "talk" | "wait" | "quiet" | "closed";

export const STAGES = ["Wysłane", "Rozmowa", "Oferta"] as const;

/** How an application ends: its word on the list, and its line in the history */
export const OUT: Record<Closed, [word: string, line: string]> = {
  rejected: ["Odmowa", "Odmowa"],
  withdrawn: ["Rezygnacja", "Rezygnujesz"],
  accepted: ["Przyjęta", "Oferta przyjęta"],
  declined: ["Odrzucona", "Odrzucasz ofertę"],
};

/** The groups of the running applications, in the order they are shown: what needs your move first */
export const GROUPS: { id: Group; title: string; fg: string }[] = [
  { id: "offer", title: "Oferta na stole", fg: "#7CCFA4" },
  { id: "talk", title: "Rozmowy", fg: "#8C877D" },
  { id: "wait", title: "Czekasz na odpowiedź", fg: "#8C877D" },
  { id: "quiet", title: "Cisza od ponad 14 dni", fg: "#C98A52" },
];

/** A stage change the foot offers to take back: the application as it was, and the words that say what happened */
export type Undo = { id: string; was: Application; what: string; company: string };

/** A day of an application: "dziś", or "27 lis" */
export function day(d: number): string {
  return d === today() ? "dziś" : dayShort(d);
}

export function ago(n: number): string {
  return n <= 0 ? "dziś" : n === 1 ? "wczoraj" : `${n} dni temu`;
}

/** Days since the CV went out */
export function waited(a: Application): number {
  return today() - a.d[0];
}

export function groupOf(a: Application): Group {
  if (a.closed) return "closed";
  if (a.reach === 2) return "offer";
  if (a.reach === 1) return "talk";
  return waited(a) >= QUIET_DAYS ? "quiet" : "wait";
}

/** The colour of a score: cobalt for the best matches, violet for good ones, plain below */
export function band(s: number): string {
  return s >= 8 ? "#93A5FF" : s >= 7 ? "#C9B8FF" : "#EFECE5";
}

/** The applications of a tab in the order of the list */
export function order(apps: Application[], tab: Tab): Application[] {
  const rank: Record<Group, number> = { offer: 0, talk: 1, wait: 2, quiet: 3, closed: 4 };
  const mine = apps.filter((a) => (tab === "closed") === !!a.closed);
  if (tab === "closed") return mine.sort((x, y) => (y.dc ?? 0) - (x.dc ?? 0));
  return mine.sort((x, y) => rank[groupOf(x)] - rank[groupOf(y)] || (x.reach ? x.d[x.reach] - y.d[y.reach] : y.d[0] - x.d[0]));
}

/** The page's title counts the applications of the tab you look at */
export function titleOf(apps: Application[], tab: Tab): { lead: string; pill: string } {
  if (!apps.length) return { lead: "Jeszcze nie masz", pill: "żadnej aplikacji" };
  const n = apps.filter((a) => (tab === "closed") === !!a.closed).length;
  if (tab === "closed") return { lead: "Za Tobą", pill: `${n} ${plural(n, ["aplikacja", "aplikacje", "aplikacji"])}` };
  return { lead: "W toku masz", pill: `${n} ${plural(n, ["aplikację", "aplikacje", "aplikacji"])}` };
}
