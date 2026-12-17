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
  endWrites();
  visit = null;
  put(null, null);
  void api.post("/auth/logout").catch(() => undefined);
}

onSessionEnd(() => {
  endWrites();
  visit = null;
  put(null, null);
});

/* Writing: one after another, in the order the person made the changes */

let queue: Promise<unknown> = Promise.resolve();

/**
 * How the writes are doing. "waiting": the server is out of reach or stumbling, and what the person changed waits in
 * its line to be sent again (nothing is lost while the page stays open). "refused": the server said no to a change,
 * and the account was read again, so the page shows what the server has.
 */
export type Saving = "ok" | "waiting" | "refused";
const REFUSED_SHOWN_MS = 8000;
let saving: Saving = "ok";
let savingTimer = 0;
const savingWatchers = new Set<() => void>();

function setSaving(next: Saving): void {
  window.clearTimeout(savingTimer);
  if (next === "refused") savingTimer = window.setTimeout(() => setSaving("ok"), REFUSED_SHOWN_MS);
  if (saving === next) return;
  saving = next;
  savingWatchers.forEach((fn) => fn());
}
export function useSaving(): Saving {
  return useSyncExternalStore(
    (fn) => {
      savingWatchers.add(fn);
      return () => savingWatchers.delete(fn);
    },
    () => saving,
  );
}

// The views keep what the person is doing in their own state, begun from the account when they open. After the account
// was read again because a change was refused, they open anew (see main.tsx), or they would go on showing the change
let opened = 0;
function reopen(): void {
  opened++;
  savingWatchers.forEach((fn) => fn());
}
export function useOpened(): number {
  return useSyncExternalStore(
    (fn) => {
      savingWatchers.add(fn);
      return () => savingWatchers.delete(fn);
    },
    () => opened,
  );
}

const unreachable = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status >= 500);

/** Asks once more after a moment when the server is out of reach or stumbling. A "no" is final */
export async function patiently(job: () => Promise<unknown>): Promise<unknown> {
  try {
    return await job();
  } catch (e) {
    if (!unreachable(e)) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    return job();
  }
}

/** A pause before the next try, cut short when the browser says the connection is back */
function untilNextTry(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    window.addEventListener("online", done);
  });
}

// Who waits for the line to empty is told when it stops moving instead (see settled)
let onStall: (() => void)[] = [];
// Changes the server said no to, counted: a wait for the line can tell that one of its own was among them
let refusals = 0;

/** One write, asked for until the server answers. Its "no" is thrown; while it cannot be reached the line waits behind it */
async function deliver(job: () => Promise<unknown>, epoch: number): Promise<void> {
  for (let tries = 0; ; tries++) {
    try {
      await job();
      if (saving === "waiting") setSaving("ok");
      return;
    } catch (e) {
      // Signed out meanwhile: the change was another account's, or nobody's
      if (!unreachable(e) || epoch !== sessionEpoch) throw e;
      // A server that answers, and answers the same error every time, will not take this change: the line moves on
      if ((e as ApiError).status !== 0 && tries >= 3) throw e;
      if (tries >= 1) {
        setSaving("waiting");
        onStall.splice(0).forEach((fn) => fn());
      }
      await untilNextTry(Math.min(1500 * 2 ** tries, 20_000));
    }
  }
}

// Changes with every sign-out: a write still in its line then belongs to nobody and is let go
let sessionEpoch = 0;
function endWrites(): void {
  sessionEpoch++;
  window.clearTimeout(flowTimer);
  flowTimer = 0;
  pendingApps.forEach((p) => window.clearTimeout(p.timer));
  pendingApps.clear();
  setSaving("ok");
}

/**
 * Puts a write at the end of the line. What it resolves to never throws. A write the server cannot be reached for is
 * tried again until it can (the ones behind it wait, so the order holds); one the server refuses is given up, and the
 * account is read again so that the page does not go on showing what was not saved.
 */
export function write(job: () => Promise<unknown>): Promise<void> {
  const epoch = sessionEpoch;
  const run = queue.then(() => (epoch === sessionEpoch ? deliver(job, epoch) : undefined)).then(
    () => undefined,
    (e: unknown) => {
      if (epoch !== sessionEpoch || (e instanceof ApiError && e.status === 401)) return;
      console.error("rpjob: a change was not saved", e);
      refusals++;
      setSaving("refused");
      // After everything already in the line: what the server has is what the page shows
      queue = queue.then(() => load()).then(reopen, () => undefined);
    },
  );
  queue = run;
  return run;
}

/** Something read again once the writes before it are in. Not a change: when it cannot be read, nothing is said */
function readAfter(job: () => Promise<unknown>): void {
  queue = queue.then(() => patiently(job)).catch(() => undefined);
}

/**
 * Resolves once everything changed so far has reached the server: a search must not run before its requirements are
 * saved. Rejects when it has not: the server refused one of the changes, or cannot be reached.
 */
export function settled(): Promise<void> {
  sendFlow();
  sendApplications();
  const failed = () => new ApiError(0, "");
  if (saving === "waiting") return Promise.reject(failed());
  const before = refusals;
  return new Promise<void>((resolve, reject) => {
    const stalled = () => reject(failed());
    onStall.push(stalled);
    void queue.then(() => {
      onStall = onStall.filter((fn) => fn !== stalled);
      if (refusals === before) resolve();
      else reject(failed());
    });
  });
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
// An application changes with every key of its note: each goes out once the typing pauses, the latest state only.
// (One request a key would fall behind the typing, and what waits in the line is lost when the page goes away.)
const APP_PAUSE_MS = 600;
const pendingApps = new Map<string, { timer: number; body: ReturnType<typeof applicationOut> }>();

function sendApplication(id: string): void {
  const pending = pendingApps.get(id);
  if (!pending) return;
  window.clearTimeout(pending.timer);
  pendingApps.delete(id);
  void write(() => api.put(`/applications/${id}`, pending.body));
}
function sendApplications(): void {
  [...pendingApps.keys()].forEach(sendApplication);
}

// Leaving the page: what waits goes out now, on requests that outlive the page
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    if (!account) return;
    if (flowTimer) {
      window.clearTimeout(flowTimer);
      flowTimer = 0;
      void api.put("/flow", flowOf(account), { keepalive: true }).catch(() => undefined);
    }
    pendingApps.forEach((pending, id) => {
      window.clearTimeout(pending.timer);
      void api.put(`/applications/${id}`, pending.body, { keepalive: true }).catch(() => undefined);
    });
    pendingApps.clear();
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
      readAfter(loadOffers);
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
      if (old && same(applicationOut(old), body)) return;
      window.clearTimeout(pendingApps.get(a.id)?.timer);
      pendingApps.set(a.id, { body, timer: window.setTimeout(() => sendApplication(a.id), APP_PAUSE_MS) });
      // A new one at once: its mark on the offers must not wait for a pause
      if (!old) sendApplication(a.id);
    });
    before.forEach((_, id) => {
      window.clearTimeout(pendingApps.get(id)?.timer);
      pendingApps.delete(id);
      void write(() => api.del(`/applications/${id}`));
    });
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
