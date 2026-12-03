import { useSyncExternalStore } from "react";

import { api, ApiError, type CvView, type Gaps, type Loosen, onSessionEnd, type ServerApplication, type ServerSearch, type ServerState } from "@/server";
import { dayNo } from "@/ui/format";
import type { Application, AppEvent, Closed, Offer as AppliedOffer } from "@/views/applications/data";
import type { Marks, Offer } from "@/views/offers/data";
import type { Search } from "@/views/requirements/data";

/**
 * What the app knows about the person using it: who is signed in, the CV on file and its reading, what the analysis
 * handed over, the search, the marks on the offers, the applications, and the offers the search found.
 *
 * All of it is the server's. It is read once, before the app shows anything (`load`), and kept here so that every view
 * opens at once, with nothing to wait for. A view changes it through `update`: the change is seen here right away and
 * goes to the server behind it, one write after another, in order.
 */

export type Account = {
  email: string;
  /** The CV on file, as the rules read it */
  cv: CvView | null;
  /** The technologies picked in the analysis to search in; null until the person has picked */
  picks: string[] | null;
  /** The skills the reading was unsure of and the person confirmed, by the question's key */
  checks: Record<string, true>;
  /** The requirements as they are being edited, and the picks their technologies started from */
  draft: Search | null;
  seed: string[] | null;
  /** The first run's walk through the eight points: the one you are on, the ones already looked at */
  sel: number;
  done: Record<number, true>;
  /** The saved search, and when it last ran to its end (0: never, the first run is not over) */
  search: Search | null;
  searchedAt: number;
  /** What that run left: so many offers of so many adverts */
  last: { left: number; of: number } | null;
  /** The marks left on the offers, and when the list was last opened */
  marks: Marks;
  seenAt: number;
  applications: Application[];
  /** A mail when a matching offer comes */
  notify: boolean;
  /** When the adverts were last fetched and when they will be next; how many there are to search */
  fetch: { lastAt: number; nextAt: number };
  adverts: number;
  /** The technology names the requirements are typed from, the ones adverts name most often first */
  techs: string[];
};

const NO_GAPS: Gaps = { offers: 0, items: [] };

let account: Account | null = null;
let offers: Offer[] = [];
let byId = new Map<number, Offer>();
let gaps: Gaps = NO_GAPS;
let loosen: Loosen[] = [];
const listeners = new Set<() => void>();

function changed(): void {
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getAccount(): Account | null {
  return account;
}
/** The account, for a component that must follow its changes */
export function useAccount(): Account | null {
  return useSyncExternalStore(subscribe, getAccount);
}

/** The offers the saved search found, best match first; and what they ask for that the CV lacks */
export function getOffers(): Offer[] {
  return offers;
}
export function useOffers(): Offer[] {
  return useSyncExternalStore(subscribe, getOffers);
}
export function offerById(id: number): Offer | undefined {
  return byId.get(id);
}
export function getGaps(): Gaps {
  return gaps;
}
export function useGaps(): Gaps {
  return useSyncExternalStore(subscribe, getGaps);
}
/** The requirements that hold back the most adverts, the tightest first */
export function getLoosen(): Loosen[] {
  return loosen;
}

/** The first run is over once a search has run to its end: from then on the app opens on the offers */
export function isReady(a: Account): boolean {
  return !!a.cv && !!a.search && a.searchedAt > 0;
}

/* Between the server's shapes and the views' */

const DAY_MS = 86_400_000;
/** "2026-11-27" → the day's number (see dayNo); nothing → 0 */
function dayOf(iso: string | null | undefined): number {
  if (!iso) return 0;
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}
function isoOf(day: number | undefined): string | null {
  return day ? new Date(day * DAY_MS).toISOString().slice(0, 10) : null;
}

function picked(list: string[]): Record<string, true> {
  const m: Record<string, true> = {};
  list.forEach((x) => (m[x] = true));
  return m;
}
function flags(ids: number[]): Record<number, true> {
  const m: Record<number, true> = {};
  ids.forEach((id) => (m[id] = true));
  return m;
}

function searchIn(s: ServerSearch): Search {
  return { ...s, roles: picked(s.roles), levels: picked(s.levels), cities: picked(s.cities), contracts: picked(s.contracts) };
}
function searchOut(s: Search): ServerSearch {
  return { ...s, roles: Object.keys(s.roles), levels: Object.keys(s.levels), cities: Object.keys(s.cities), contracts: Object.keys(s.contracts) };
}

function applicationIn(a: ServerApplication): Application {
  return {
    id: a.id,
    offer: a.offer as AppliedOffer,
    reach: a.reach,
    d: [dayOf(a.d[0]), dayOf(a.d[1]), dayOf(a.d[2])],
    closed: a.closed as Closed | "",
    dc: dayOf(a.dc),
    next: a.next,
    term: a.term,
    short: a.short,
    when: a.when,
    note: a.note,
    ev: a.ev.map(([day, what, note]): AppEvent => [dayOf(day), what, note]),
  };
}
/** An application as the server keeps it (the advert itself it knows by the id) */
function applicationOut(a: Application) {
  return {
    reach: a.reach,
    d: [isoOf(a.d[0]), isoOf(a.d[1]), isoOf(a.d[2])],
    closed: a.closed ?? "",
    dc: a.closed ? isoOf(a.dc) : null,
    next: (a.next ?? "").slice(0, 200),
    term: (a.term ?? "").slice(0, 80),
    short: (a.short ?? "").slice(0, 40),
    when: (a.when ?? "").slice(0, 200),
    note: a.note.slice(0, 8000),
    ev: a.ev.slice(0, 200).map(([day, what, note]) => [isoOf(day), what, note]),
  };
}

function accountOf(st: ServerState): Account {
  const flow = st.flow ?? {};
  const draft = flow.draft && typeof flow.draft === "object" && Array.isArray((flow.draft as Search).techs) ? (flow.draft as Search) : null;
  const applications = st.applications.map(applicationIn);
  return {
    email: st.user.email,
    cv: st.cv,
    picks: flow.picks ?? null,
    checks: picked(Object.keys(flow.checks ?? {}).filter((key) => flow.checks?.[key])),
    draft,
    seed: flow.seed ?? null,
    sel: flow.sel ?? 0,
    done: picked(Object.keys(flow.done ?? {})) as Record<number, true>,
    search: st.search ? searchIn(st.search) : null,
    searchedAt: st.searchedAt,
    last: st.last,
    // An advert a CV went to says so on its row: that mark is the application itself
    marks: { seen: flags(st.marks.seen), saved: flags(st.marks.saved), gone: flags(st.marks.gone), sent: flags(applications.map((a) => Number(a.id))) },
    seenAt: st.seenAt,
    applications,
    notify: st.notify,
    fetch: st.fetch,
    adverts: st.adverts,
    techs: st.techs,
  };
}

/* Reading */

type Found = { offers: Offer[]; gaps: Gaps; loosen?: Loosen[] };

function put(next: Account | null, found: Found | null): void {
  account = next;
  if (found || !next) {
    offers = found?.offers ?? [];
    gaps = found?.gaps ?? NO_GAPS;
    loosen = found?.loosen ?? [];
    byId = new Map(offers.map((o) => [o.id, o]));
  }
  changed();
}

/**
 * Reads who is signed in and everything of theirs, the offers too once a search has run. Nobody signed in: null.
 * Throws when the server cannot be asked at all.
 */
export async function load(): Promise<Account | null> {
  let st: ServerState;
  try {
    st = await api.get<ServerState>("/app");
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      visit = null;
      put(null, null);
      return null;
    }
    throw e;
  }
  const next = accountOf(st);
  const found = isReady(next) ? await api.get<Found>("/offers") : null;
  visit = null;
  put(next, found ?? { offers: [], gaps: NO_GAPS });
  return next;
}

/** The offers again, after something they are counted from has changed (a search run, a skill confirmed) */
export async function loadOffers(): Promise<void> {
  const found = await api.get<Found>("/offers");
  if (account) put(account, found);
}

/** What only the server's answers change: the CV after an upload, the moment and the result of a search run */
export function take(patch: Partial<Pick<Account, "cv" | "searchedAt" | "last" | "adverts">>): void {
  if (!account) return;
  account = { ...account, ...patch };
  changed();
}

export function signOut(): void {
  if (!account) return;
  window.clearTimeout(flowTimer);
  flowTimer = 0;
  visit = null;
  put(null, null);
  void api.post("/auth/logout").catch(() => undefined);
}

onSessionEnd(() => {
  window.clearTimeout(flowTimer);
  flowTimer = 0;
  visit = null;
  put(null, null);
});

/* Writing: one after another, in the order the person made the changes */

let queue: Promise<unknown> = Promise.resolve();

/** Asks once more after a moment when the server is out of reach or stumbling. A "no" is final */
export async function patiently(job: () => Promise<unknown>): Promise<unknown> {
  try {
    return await job();
  } catch (e) {
    // The server out of reach or stumbling: once more after a moment. A "no" is final
    if (!(e instanceof ApiError) || (e.status !== 0 && e.status < 500)) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    return job();
  }
}

/** Puts a write at the end of the line. What it resolves to never throws: a failed write is reported, the next ones go on */
export function write(job: () => Promise<unknown>): Promise<void> {
  const run = queue.then(() => patiently(job)).then(
    () => undefined,
    (e: unknown) => {
      if (!(e instanceof ApiError && e.status === 401)) console.error("rpjob: a change was not saved", e);
    },
  );
  queue = run;
  return run;
}

/** Resolves once everything changed so far has reached the server: a search must not run before its requirements are saved */
export function settled(): Promise<void> {
  sendFlow();
  return queue.then(() => undefined);
}

// The first run's state changes with every click: it goes out once the clicking pauses
const FLOW_PAUSE_MS = 500;
let flowTimer = 0;

function flowOf(a: Account) {
  return { picks: a.picks, checks: a.checks, draft: a.draft, seed: a.seed, sel: a.sel, done: a.done };
}
function sendFlow(): void {
  if (!flowTimer) return;
  window.clearTimeout(flowTimer);
  flowTimer = 0;
  if (!account) return;
  const body = flowOf(account);
  void write(() => api.put("/flow", body));
}
// Leaving the page: what waits goes out now, on a request that outlives the page
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    if (!flowTimer || !account) return;
    window.clearTimeout(flowTimer);
    flowTimer = 0;
    void api.put("/flow", flowOf(account), { keepalive: true }).catch(() => undefined);
  });
}

type MarkChange = { id: number; seen?: boolean; saved?: boolean; gone?: boolean };
const MARK_KINDS = ["seen", "saved", "gone"] as const;

function marksChanged(was: Marks, now: Marks): MarkChange[] {
  const ids = new Set<number>();
  MARK_KINDS.forEach((k) => [was[k], now[k]].forEach((m) => Object.keys(m).forEach((id) => ids.add(Number(id)))));
  const changes: MarkChange[] = [];
  ids.forEach((id) => {
    const change: MarkChange = { id };
    MARK_KINDS.forEach((k) => {
      if (!!was[k][id] !== !!now[k][id]) change[k] = !!now[k][id];
    });
    if (Object.keys(change).length > 1) changes.push(change);
  });
  return changes;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function sync(was: Account, now: Account): void {
  if (!same(flowOf(was), flowOf(now))) {
    window.clearTimeout(flowTimer);
    flowTimer = window.setTimeout(sendFlow, FLOW_PAUSE_MS);
    // A confirmed skill changes every score: the offers are read again once the server knows
    if (!same(was.checks, now.checks) && isReady(now)) {
      sendFlow();
      void write(loadOffers);
    }
  }
  if (now.search && !same(was.search, now.search)) {
    const body = searchOut(now.search);
    void write(() => api.put("/search", body));
  }
  if (was.marks !== now.marks) {
    const changes = marksChanged(was.marks, now.marks);
    for (let i = 0; i < changes.length; i += 400) {
      const part = changes.slice(i, i + 400);
      void write(() => api.post("/offers/marks", { changes: part }));
    }
  }
  if (was.seenAt !== now.seenAt) void write(() => api.post("/offers/opened"));
  if (was.notify !== now.notify) {
    const on = now.notify;
    void write(() => api.put("/search/notify", { on }));
  }
  if (was.applications !== now.applications) {
    const before = new Map(was.applications.map((a) => [a.id, a]));
    now.applications.forEach((a) => {
      const old = before.get(a.id);
      before.delete(a.id);
      const body = applicationOut(a);
      if (!old || !same(applicationOut(old), body)) void write(() => api.put(`/applications/${a.id}`, body));
    });
    before.forEach((_, id) => void write(() => api.del(`/applications/${id}`)));
  }
}

/** A change the person made: seen by every view at once, and sent to the server behind it */
export function update(patch: Partial<Account>): void {
  if (!account) return;
  const was = account;
  account = { ...account, ...patch };
  changed();
  sync(was, account);
}

/* The visit */

export type Visit = {
  /** The list was last opened on an earlier day: what came since then goes first */
  back: boolean;
  /** How many days ago that was */
  days: number;
};

// A visit lasts as long as the page does: what was true when it began decides what counts as new on the list,
// however many times the person goes to another tab of the app and back
let visit: Visit | null = null;

export function visitNow(): Visit {
  if (!visit) {
    const last = account?.seenAt ?? 0;
    const days = last ? dayNo() - dayNo(last) : 0;
    visit = { back: days >= 1, days };
  }
  return visit;
}
