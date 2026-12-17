/**
 * What the Analysis view shows: the CV on file as the server's rules read it (rpjob.services.cv, no model), and in the
 * tab "CV" a newer one that waits beside it until the person takes it. The view only reads the exports below.
 */

import { getAccount, take, update, write } from "@/account";
import { api, type CvCheck, type CvDiff, type CvLine, type CvPiece, type CvProfile, type CvSkill, type CvView } from "@/server";
import { dayLong, dayNo, plural } from "@/ui/format";
import { sendCv } from "@/views/welcome/data";

export type Rule = { label: string; detail: string; ms: number };

/** A line of the page: plain text and the finds the rules marked in it */
export type Line = CvLine;
export type Piece = CvPiece;
export type PaperSection = CvView["paper"][number];
export type Head = CvView["head"];

/** A technology: the months counted from the dates of the jobs that name it (0 = only listed among the skills), and where it was found */
export type Skill = CvSkill;
/** A skill the reading is unsure of: it joins the profile only when the person switches it on */
export type Check = CvCheck;
export type Profile = CvProfile;

export type Reading = {
  file: { name: string; pages: string; since: string };
  /** What the title's pill lands on */
  role: string;
  head: Head;
  rules: Rule[];
  paper: PaperSection[];
  skills: Skill[];
  checks: Check[];
  profile: Profile;
  beyond: string[];
  /** What the CV says the person is only learning (never counted), and the tools the dictionary does not know yet */
  learning: string[];
  unknown: string[];
  /** The longest any technology was used: the bars of the list are drawn against it */
  maxMonths: number;
};

export type DiffLine = { sign: string; name: string; what: string; detail: string; color: string };
/** What a newer CV changes: the lines, what it adds (marked green in its text and on the list), and two sentences under them */
export type Diff = { lines: DiffLine[]; fresh: Record<string, string>; note: string; same: string };
export const NO_DIFF: Diff = { lines: [], fresh: {}, note: "", same: "" };

/** The roles the title's pill tries while the CV is read */
export const ROLE_CYCLE = ["Frontend Developer", "DevOps Engineer", "Data Engineer", "QA Engineer", "Backend Developer", "Cloud Architect", "Mobile Developer", "Security Analyst"];

/** The wait before the first rule starts, and the least time an upload is shown */
export const READ_DELAY = 350;
export const UPLOAD_MS = 800;

/** Rows of the technology list before "Pokaż wszystkie", and how many can be picked to search in */
export const SHOWN = 8;
export const MAX_FOCUS = 6;

/** How long each rule takes, and all of them together: the same for every CV, the clock of the reading runs on it.
    Half of what the board gives it (the owner, 2026-12-01, asked for the long animations to be shortened) */
export const RULE_MS = [300, 400, 600, 500, 300, 300];
export const TOTAL_MS = RULE_MS.reduce((a, b) => a + b, 0);
/** The reading's time as the view says it: "2,4 s" */
export const TOTAL_TEXT = `${(TOTAL_MS / 1000).toFixed(1).replace(".", ",")} s`;

function pagesText(n: number): string {
  return `${n} ${plural(n, ["strona", "strony", "stron"])}`;
}

/** The server's reading as the view shows it */
export function readingOf(cv: CvView): Reading {
  const p = cv.profile;
  return {
    file: { name: cv.file.name, pages: pagesText(cv.file.pages), since: dayLong(dayNo(cv.file.at)) },
    // A CV without a title under the name: its level and first role stand in
    role: cv.role || [p.level, p.roles[0]].filter(Boolean).join(" ") || "Twoje CV",
    head: cv.head,
    rules: cv.rules.map((r, i) => ({ ...r, ms: RULE_MS[i] ?? RULE_MS[RULE_MS.length - 1] })),
    paper: cv.paper,
    skills: cv.skills,
    checks: cv.checks,
    profile: p,
    beyond: cv.beyond,
    learning: cv.learning ?? [],
    unknown: cv.unknown ?? [],
    maxMonths: Math.max(1, ...cv.skills.map((s) => s.months)),
  };
}

const NO_CV: Reading = {
  file: { name: "", pages: "", since: "" },
  role: "",
  head: { name: "", lines: [] },
  rules: [],
  paper: [],
  skills: [],
  checks: [],
  profile: { name: "", years: 0, since_first: 0, since: "", positions: 0, level: "", level_from: "", level_by_years: "", roles: [], city: "", languages: [] },
  beyond: [],
  learning: [],
  unknown: [],
  maxMonths: 1,
};

/** The CV on file, as read */
export function cvOnFile(): Reading {
  const cv = getAccount()?.cv;
  return cv ? readingOf(cv) : NO_CV;
}

/** The technologies ticked to search in: the person's own once they have picked, before that what the reading proposes */
export function picksNow(): Record<string, boolean> {
  const account = getAccount();
  const picks = account?.picks ?? account?.cv?.facts.techs ?? [];
  return Object.fromEntries(picks.map((name) => [name, true]));
}

/** The first run hands its picks over to the requirements, in the order of the list */
export function keepPicks(picks: Record<string, boolean>): void {
  const skills = getAccount()?.cv?.skills ?? [];
  update({ picks: skills.filter((s) => picks[s.name]).map((s) => s.name) });
}

/** The skills the reading was unsure of and the person switched on, by the question's key; saved at once */
export function checksNow(): Record<string, true> {
  return getAccount()?.checks ?? {};
}
export function keepChecks(checks: Record<string, true>): void {
  const now = checksNow();
  const keys = Object.keys(checks);
  if (keys.length !== Object.keys(now).length || keys.some((k) => !now[k])) update({ checks });
}

/** What the saved search asks for: tinted in the CV and tagged "szukasz" on the list (the app's tab) */
export function searchedNow(): Record<string, boolean> {
  const search = getAccount()?.search;
  return search ? Object.fromEntries(search.techs.map((name) => [name, true])) : {};
}

/* A newer CV, in the app's tab */

const SIGNS: Record<CvDiff["lines"][number]["kind"], [sign: string, color: string]> = {
  new: ["+", "#7CCFA4"],
  years: ["↑", "#C9B8FF"],
  gone: ["−", "#F0A35E"],
  fact: ["↑", "#C9B8FF"],
};

function diffOf(d: CvDiff): Diff {
  return { lines: d.lines.map((x) => ({ sign: SIGNS[x.kind][0], color: SIGNS[x.kind][1], name: x.name, what: x.what, detail: x.detail })), fresh: d.fresh, note: d.note, same: d.same };
}

export type NewCv = { view: CvView; reading: Reading; diff: Diff };

/**
 * Sends a newer CV. The server reads it and keeps it beside the one on file: nothing changes until `keepNewCv`.
 * Rejects with what `problemFrom` (the Welcome view's data) can word.
 */
export function sendNewCv(file: File, signal: AbortSignal): Promise<NewCv> {
  return sendCv<{ cv: CvView; diff: CvDiff }>(file, () => undefined, signal, true).then((got) => ({ view: got.cv, reading: readingOf(got.cv), diff: diffOf(got.diff) }));
}

/** The newer CV is the one on file from now on. The search that follows waits for the server to know */
export function keepNewCv(newer: NewCv): void {
  void write(async () => {
    const got = await api.post<{ cv: CvView }>("/cv/accept");
    take({ cv: got.cv });
  });
  take({ cv: newer.view });
  // A confirmed skill stays confirmed only if the newer CV still asks about it
  const asked = new Set(newer.view.checks.map((c) => c.key));
  const kept: Record<string, true> = {};
  Object.keys(checksNow()).forEach((key) => {
    if (asked.has(key)) kept[key] = true;
  });
  keepChecks(kept);
}

/** The person stays with the CV on file */
export function dropNewCv(): void {
  void write(() => api.del("/cv/pending"));
}
