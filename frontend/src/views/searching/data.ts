import { getAccount, loadOffers, patiently, settled, take } from "@/account";
import { api, type SearchRun } from "@/server";
import { fmt, num, plural } from "@/ui/format";
import { describe, searchName, startSearch } from "@/views/requirements/data";

/**
 * The search as the page shows it. The search itself is the server's: it runs the saved requirements over the adverts
 * and answers with what each requirement leaves and the scores of the offers that stay (`runSearch`). The page starts
 * before that answer is in, on what the app already knows (how many adverts there are: `openField`), and plans the
 * rest of the run when it comes (`plan`). Everything the run's clock is read against is planned here.
 */

/** One requirement of the search: its label on the sheet, its value, and the word the status line uses ("Sprawdzam poziom: Senior") */
export type Line = { label: string; value: string; checking: string };

const CHECKING = ["technologie", "stanowisko", "poziom", "miejsce", "stawkę", "umowę", "język", "wykluczenia"];
/** How many requirements a search has: the lines of the sheet */
export const LAST = CHECKING.length;

/** What the sheet says is searched for: the account's saved search, in its own words */
export function searchNow(): { title: string; lines: Line[] } {
  const saved = getAccount()?.search ?? startSearch();
  const said = describe(saved).lines;
  return { title: searchName(saved), lines: CHECKING.map((checking, j) => ({ label: said[j].label, value: said[j].value, checking })) };
}

/** Runs the saved search on the server, the requirements saved first, and reads the offers it leaves */
export async function runSearch(): Promise<SearchRun> {
  await settled();
  const got = (await patiently(() => api.post<SearchRun>("/search/run"))) as SearchRun;
  await loadOffers();
  return got;
}

/** The search has run to its end: the first run is over, and the tabs know when the offers were last looked through */
export function markSearched(): void {
  take({ searchedAt: Date.now(), last: { left: LEFT, of: N }, adverts: N });
}

// The run, in ms. These are minimum times, kept even when the real search answers sooner, so that no state flashes by:
// the page settles, the adverts come in and stay whole for a moment; each requirement gets a beat to become the current line,
// its turn of the sweep (a shorter look when it drops nothing), and a beat for its count to land; a pause, the scores, a pause, the result.
// Shortened to about half of the board's run (the owner, 2026-12-01, asked for the long animations to be shortened).
export const T_IN = 400;
export const IN_MS = 700;
export const IN_HOLD = 200;
export const PRE = 70;
export const TURN = 620;
export const POST = 130;
export const GLANCE = 220;
export const POST0 = 100;
export const BEAT = 260;
export const SCORE_MS = 1050;
export const END_BEAT = 220;
export const ZOOM = 4.6;
export const ZOOM_MS = 1150;
// Star Border on the button: one lap takes this long; its light, from tail to head
export const STAR_MS = 2600;
export const STAR_TAIL = [88, 114, 248] as const;
export const STAR_HEAD = [176, 189, 255] as const;
// Count Up: how long a number takes to reach its value
export const COUNT_MS = 380;
export const OMEGA = (Math.PI * 2) / TURN;
export const A0 = -Math.PI / 2;

/** Not planned yet: a moment the clock never reaches */
const NEVER = Number.POSITIVE_INFINITY;
/** The longest a run can take (every requirement drops something): the bar runs against it until the answer is in */
const LONGEST = T_IN + IN_MS + IN_HOLD + LAST * (PRE + TURN + POST) + BEAT + SCORE_MS + END_BEAT;

/* What the server's answer gives. Until it is in: the adverts alone, and nothing planned past their coming in */

/** Adverts at the start, then what is left after each requirement */
export let FUNNEL: number[] = [0];
/** Match scores of the offers that stay, best first */
export let SCORES: number[] = [];
export let N = 0;
export let LEFT = 0;
export let CUTS: number[] = [];
/** What the result says beside the count */
export let RESULT = { source: "No Fluff Jobs, JustJoin.it, solid.jobs · branża IT", companies: 0, remotePct: 0, top: 0, from8: 0, from7: 0, median: 0 };

export let T_FILTER = NEVER;
export let STARTS: number[] = [];
export let TURNS: number[] = [];
export let ENDS: number[] = [];
export let T_LAST = NEVER;
export let T_SCORE = NEVER;
export let T_RATED = NEVER;
export let T_DONE = NEVER;
/** After this nothing on the page changes any more: the drawing stops */
export let T_STILL = NEVER;
/** The moment the page is shown at when motion is unwanted: the finished search */
export let T_HELD_DONE = NEVER;
/** Where "Pomiń" jumps to: the scores are in, the result still arrives in its own time */
export let T_SKIP = NEVER;
/** From this moment the dots that stay are told apart from the rest (before any is drawn, when the answer was quick) */
export let STAY_AT = NEVER;

// The dots: the ones that stay sit in the middle, best first; around them, ring by ring, those dropped by the later requirements;
// the outer field is what the first one drops. A sunflower's seed pattern keeps them evenly spread.
const GOLD = Math.PI * (3 - Math.sqrt(5));
export let DOT_R = new Float32Array(0);
export let DOT_A = new Float32Array(0);
export let DOT_OUT = new Float32Array(0);

let landed = false;
// The bar: from this moment and this share it runs to the end of the run as planned
let barAt = T_IN;
let barFrom = 0;

function seed(n: number): void {
  N = n;
  DOT_R = new Float32Array(n);
  DOT_A = new Float32Array(n);
  DOT_OUT = new Float32Array(n).fill(NEVER);
  for (let i = 0; i < n; i++) {
    DOT_R[i] = Math.sqrt((i + 0.5) / n);
    DOT_A[i] = (i * GOLD) % (Math.PI * 2);
  }
}

/** A run begins: the adverts are known (the app counted them when it opened), what the search leaves is not yet */
export function openField(adverts: number): void {
  landed = false;
  FUNNEL = [adverts];
  SCORES = [];
  LEFT = 0;
  CUTS = [];
  RESULT = { ...RESULT, companies: 0, remotePct: 0, top: 0, from8: 0, from7: 0, median: 0 };
  STARTS = [];
  TURNS = [];
  ENDS = [];
  T_FILTER = T_LAST = T_SCORE = T_RATED = T_DONE = T_STILL = T_HELD_DONE = T_SKIP = STAY_AT = NEVER;
  barAt = T_IN;
  barFrom = 0;
  seed(adverts);
}

/**
 * The server's answer is in, at the moment `at` of the run: the rest of the run is planned from it. An answer that
 * came while the adverts were still coming in changes nothing of the timing; a later one makes the adverts wait for it.
 */
export function plan(run: SearchRun, at: number): void {
  barFrom = share(at);
  barAt = Math.max(T_IN, at);
  landed = true;

  FUNNEL = run.funnel;
  SCORES = run.scores;
  LEFT = FUNNEL[FUNNEL.length - 1];
  if (FUNNEL[0] !== N) seed(FUNNEL[0]);
  const sorted = [...SCORES].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  RESULT = {
    source: run.source || RESULT.source,
    companies: run.companies,
    remotePct: run.remotePct,
    top: sorted.length ? sorted[sorted.length - 1] : 0,
    from8: SCORES.filter((s) => s >= 8).length,
    from7: SCORES.filter((s) => s >= 7).length,
    median: !sorted.length ? 0 : sorted.length % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10,
  };

  T_FILTER = Math.max(T_IN + IN_MS, at) + IN_HOLD;
  STAY_AT = at > T_IN ? at : -NEVER;
  STARTS = [];
  TURNS = [];
  ENDS = [];
  CUTS = [];
  let last = T_FILTER;
  for (let k = 0; k < LAST; k++) {
    const cut = FUNNEL[k] - FUNNEL[k + 1];
    CUTS.push(cut);
    STARTS.push(last);
    TURNS.push(last + PRE);
    ENDS.push(last + PRE + (cut ? TURN : GLANCE));
    last = ENDS[k] + (cut ? POST : POST0);
  }
  T_LAST = last;
  T_SCORE = T_LAST + BEAT;
  T_RATED = T_SCORE + SCORE_MS;
  T_DONE = T_RATED + END_BEAT;
  T_STILL = T_DONE + 1900;
  T_HELD_DONE = T_DONE + 5000;
  T_SKIP = T_RATED - 200;

  for (let i = 0; i < N; i++) {
    let step = LAST;
    for (let k = 0; k < LAST; k++) {
      if (i >= FUNNEL[k + 1]) {
        step = k;
        break;
      }
    }
    if (step === LAST) {
      DOT_OUT[i] = NEVER;
      continue;
    }
    // It goes dark when the sweep, on that requirement's turn, comes round to it
    const turn = A0 + OMEGA * (TURNS[step] - T_FILTER);
    let d = (DOT_A[i] - turn) % (Math.PI * 2);
    if (d < 0) d += Math.PI * 2;
    DOT_OUT[i] = TURNS[step] + d / OMEGA;
  }
}

export function clamp(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
export function ease(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}
function easeOut(x: number): number {
  return 1 - Math.pow(1 - x, 3);
}
/** Count Up: the number shown at t on the way from one value to another, whole or (`by` 10) to one decimal place */
function count(from: number, to: number, t: number, start: number, ms = COUNT_MS, by = 1): number {
  return Math.round((from + (to - from) * easeOut(clamp((t - start) / ms))) * by) / by;
}

/** How much of the run is behind, 0–1. It only ever grows, also when the answer comes late and the run gets longer */
function share(t: number): number {
  if (!landed) return Math.min(0.9, clamp((t - T_IN) / (LONGEST - T_IN)));
  return barFrom + (1 - barFrom) * clamp((t - barAt) / (T_DONE - barAt));
}

export type Kind = "in" | "left" | "score" | "done";

/** Everything the page says at a moment of the run */
export type Moment = {
  /** -1 while the adverts come in, 0–7 the requirement being checked, 8 all checked, 9 the result is in */
  step: number;
  /** How many requirements have their count */
  counted: number;
  /** The adverts' line is complete / has started counting */
  src: boolean;
  srcOn: boolean;
  kind: Kind;
  lead: string;
  pill: string;
  pct: number;
  /** How many of the offers that stay have their score */
  scored: number;
  nums: { src: number; rows: number[]; sum: number; res: [number, number, number, number] };
};

const ADVERTS: [string, string, string] = ["ogłoszenie", "ogłoszenia", "ogłoszeń"];
const NO_ROWS = CHECKING.map(() => 0);

function words(t: number): Pick<Moment, "step" | "counted" | "src" | "srcOn" | "kind" | "lead" | "pill"> {
  const leftTxt = `${fmt(LEFT)} ${plural(LEFT, ["ofertę", "oferty", "ofert"])}`;
  if (t >= T_DONE) return { step: 9, counted: LAST, src: true, srcOn: true, kind: "done", lead: "Dla Ciebie mamy", pill: leftTxt };
  if (t >= T_SCORE) return { step: 8, counted: LAST, src: true, srcOn: true, kind: "score", lead: "Oceniamy", pill: leftTxt };
  if (t < T_FILTER) {
    // The title names all the adverts from the start: counting them in by thirds read as three different totals (the
    // owner, 2026-12-03: "pokazuje raz 3400, potem 10600, ile w końcu?")
    const p = (t - T_IN) / IN_MS;
    const n = N;
    return { step: -1, counted: 0, src: p >= 1, srcOn: t >= T_IN, kind: "in", lead: "Przeglądamy", pill: `${fmt(n)} ${plural(n, ADVERTS)}` };
  }
  let step = 0;
  while (step < LAST - 1 && t >= STARTS[step + 1]) step++;
  if (t >= T_LAST) step = 8;
  let counted = 0;
  while (counted < LAST && t >= ENDS[counted]) counted++;
  const n = FUNNEL[counted];
  // Until the first requirement has its count the title still speaks of adverts
  if (!counted) return { step, counted: 0, src: true, srcOn: true, kind: "in", lead: "Przeglądamy", pill: `${fmt(n)} ${plural(n, ADVERTS)}` };
  return { step, counted, src: true, srcOn: true, kind: "left", lead: plural(n, ["Zostaje", "Zostają", "Zostaje"]), pill: `${fmt(n)} ${plural(n, ["oferta", "oferty", "ofert"])}` };
}

export function moment(t: number): Moment {
  const w = words(t);
  const scored =
    w.step === 8 && w.kind === "score" ? Math.min(LEFT, Math.round(clamp((t - T_SCORE - 250) / (SCORE_MS - 650)) * LEFT)) : w.step > 8 ? LEFT : 0;
  return {
    ...w,
    pct: Math.round(share(t) * 100),
    scored,
    nums: {
      src: count(0, N, t, T_IN, IN_MS),
      rows: landed ? CUTS.map((_, j) => count(FUNNEL[j], FUNNEL[j + 1], t, ENDS[j])) : NO_ROWS,
      sum: count(0, LEFT, t, T_LAST + 150, 700),
      res: [count(0, LEFT, t, T_DONE + 600, 800), count(0, RESULT.top, t, T_DONE + 700, 800, 10), count(0, RESULT.from8, t, T_DONE + 800, 800), count(0, RESULT.from7, t, T_DONE + 900, 800)],
    },
  };
}

const LEFT_WORDS: [string, string, string] = ["oferta", "oferty", "ofert"];

/** The line under the field: what is being done right now */
export function statusText(m: Moment, lines: Line[]): string {
  if (m.step < 0) return RESULT.source.includes(",") && RESULT.source.includes("·") ? `Zbieram ogłoszenia z ${RESULT.source.split("·")[0].split(",").length} portali` : `Zbieram ogłoszenia z ${RESULT.source.split(",")[0]}`;
  if (m.step < LAST) return `Sprawdzam ${lines[m.step].checking}: ${lines[m.step].value}`;
  if (m.kind === "left") return `${plural(LEFT, ["Zostaje", "Zostają", "Zostaje"])} ${fmt(LEFT)} ${plural(LEFT, LEFT_WORDS)}`;
  if (m.kind === "score") return `Liczę dopasowanie do CV: ${m.scored} z ${LEFT}`;
  return `Gotowe w ${(T_DONE / 1000).toFixed(1).replace(".", ",")} s`;
}

/** The line under the sheet */
export function sheetNote(m: Moment): string {
  if (m.kind === "done") return LEFT ? `Ocena dopasowania do CV: najlepsza ${num(RESULT.top)}, mediana ${num(RESULT.median)}.` : "Żadne ogłoszenie nie spełnia wszystkich wymagań naraz.";
  if (m.kind === "score") return `Liczę dopasowanie do CV: ${m.scored} z ${LEFT}`;
  return "Każda linia dostaje to, co po niej zostaje.";
}

/** How much of the first requirement's rest a line keeps, as the width of its rule */
export function barWidth(j: number): string {
  return `${Math.max(1.5, FUNNEL[1] ? Math.round((FUNNEL[j + 1] / FUNNEL[1]) * 1000) / 10 : 0)}%`;
}
