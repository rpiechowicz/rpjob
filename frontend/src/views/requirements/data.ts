import { type Account, getAccount, update } from "@/account";
import { fmt, whenText, yearsText } from "@/ui/format";

/**
 * Everything the Requirements view knows: the app's dictionaries, what the CV's analysis hands over,
 * the saved search and the search being edited. The small dictionaries are the app's own; the technology names,
 * the CV's facts and the search itself are the account's (`fromCv`, `loadStore`, `keepStore`, `saveSearch`).
 */

/** A set of picked names, as the board keeps them */
export type Picked = Record<string, true>;

/** One search: the eight points of the sheet */
export type Search = {
  techs: string[];
  /** true: an offer must have all the technologies; false: any of them */
  all: boolean;
  roles: Picked;
  levels: Picked;
  remote: boolean;
  hybrid: boolean;
  office: boolean;
  cities: Picked;
  /** 0 means no limit */
  minPay: number;
  noPay: boolean;
  contracts: Picked;
  /** Language code → level (2 A2 … 6 C2, 7 native) */
  langs: Record<string, number>;
  excl: string[];
};

// Dictionaries the app has before any search (its taxonomy), not offers: nothing here is counted
export const ROLES = ["Fullstack", "Frontend", "Backend", "Mobile", "DevOps", "Data", "QA", "Security", "Embedded", "Architekt", "PM", "Analityk", "UX", "ERP", "Support", "GameDev"];
const ROLE_LABEL: Record<string, string> = { Data: "Data i AI", QA: "Tester / QA", Security: "Bezpieczeństwo", PM: "PM / Product", UX: "UX / UI", ERP: "ERP / SAP", Support: "Wsparcie IT" };
export const LEVELS = ["Junior", "Mid", "Senior", "Lead"];
export const CITIES = ["Warszawa", "Kraków", "Wrocław", "Gdańsk", "Poznań", "Łódź", "Katowice", "Gdynia", "Białystok", "Szczecin", "Rzeszów", "Lublin"];
export const CITIES_SHOWN = 8;
export const LANGS = ["pl", "en", "de", "fr", "es", "it", "uk", "nl"];
export const LANG_NAME: Record<string, string> = { pl: "polski", en: "angielski", de: "niemiecki", fr: "francuski", es: "hiszpański", it: "włoski", uk: "ukraiński", nl: "niderlandzki" };
/** Levels as offers give them: 2 A2 … 6 C2, 7 native */
export const LANG_LEVELS: [number, string][] = [[2, "A2"], [3, "B1"], [4, "B2"], [5, "C1"], [6, "C2"], [7, "ojczysty"]];
const LEVEL_NAME: Record<number, string> = { 2: "A2", 3: "B1", 4: "B2", 5: "C1", 6: "C2", 7: "ojczysty" };
export const PICKS = [15000, 20000, 25000, 30000];
export const CV_ADD = 10;
export const EX_ADD = 10;

/** The eight points, as the sheet names them */
export const PANES = ["Technologie", "Stanowisko", "Poziom", "Gdzie", "Stawka", "Umowa", "Język", "Nie chcę"];
/** The title asks about the point you are on: "Powiedz, [w czym] chcesz pracować" */
export const ASK = ["w czym", "jako kto", "na jakim poziomie", "gdzie", "za ile", "na jakiej umowie", "w jakim języku", "z czym nie"];

/** The technology names the requirements are typed from, the ones adverts name most often first */
export function techsNow(): string[] {
  return getAccount()?.techs ?? [];
}

type CvFacts = {
  techs: string[];
  roles: string[];
  level: string;
  city: string;
  langs: Record<string, number>;
  /** Every skill with the years the reading counted ("" when the CV gives it no dates) */
  skills: [string, string][];
  /** General names the CV shows work with without using them ("SQL" beside PostgreSQL) */
  near: string[];
};

const NO_FACTS: CvFacts = { techs: [], roles: [], level: "", city: "", langs: {}, skills: [], near: [] };
let factsOf: { cv: Account["cv"]; picks: Account["picks"]; checks: Account["checks"]; facts: CvFacts } | null = null;

/**
 * What the analysis hands over: the technologies picked there (before anyone picked, the ones the reading proposes),
 * and every skill with the years it counted. A skill the reading was unsure of is among them only once the person
 * has confirmed it.
 */
export function fromCv(): CvFacts {
  const account = getAccount();
  const cv = account?.cv;
  if (!account || !cv) return NO_FACTS;
  if (factsOf && factsOf.cv === cv && factsOf.picks === account.picks && factsOf.checks === account.checks) return factsOf.facts;
  const skills: [string, string][] = cv.skills.map((k) => [k.name, k.months ? k.years : ""]);
  const have = new Set(cv.skills.map((k) => k.name));
  cv.checks.forEach((c) => {
    if (!account.checks[c.key]) return;
    c.names.forEach((name) => {
      if (have.has(name)) return;
      have.add(name);
      skills.push([name, c.years ? yearsText(c.years) : ""]);
    });
  });
  const langs: Record<string, number> = {};
  // Only the languages the sheet can show: one it could not show would narrow the search unseen
  LANGS.forEach((l) => {
    if (cv.facts.langs[l]) langs[l] = cv.facts.langs[l];
  });
  const facts: CvFacts = {
    techs: account.picks ?? cv.facts.techs,
    roles: cv.facts.roles.filter((r) => ROLES.indexOf(r) >= 0),
    level: LEVELS.indexOf(cv.facts.level) >= 0 ? cv.facts.level : "",
    city: cv.facts.city,
    langs,
    skills,
    near: cv.facts.near ?? [],
  };
  factsOf = { cv, picks: account.picks, checks: account.checks, facts };
  return facts;
}

/** The cities of the "Gdzie" point: the app's list, then the CV's own and any the search already has */
export function cityList(st: Search): string[] {
  const extra = [fromCv().city].concat(Object.keys(st.cities)).filter((c, i, all) => c && CITIES.indexOf(c) < 0 && all.indexOf(c) === i);
  return extra.length ? CITIES.concat(extra) : CITIES;
}

/** Where the "Poziom" point starts from, in the CV's own terms */
export function levelNote(): string {
  const p = getAccount()?.cv?.profile;
  if (!p || !p.level) return "Z CV poziom nie wynika, więc zaczynamy bez niego.";
  if (p.level_from === "years") return `Z CV: ${yearsText(p.years)} pracy, czyli ${p.level}.`;
  const word = `„${p.level}” ${p.level_from === "title" ? "w tytule" : "w nazwie stanowiska"}`;
  return p.since_first ? `Z CV: ${yearsText(p.since_first)} od pierwszej pracy i ${word}.` : `Z CV: ${word}.`;
}

/** The saved search, as the tab knows it: when it last ran, when the adverts are fetched next, and what it left */
export function lastNow(): { when: string; next: string; left: number; of: number } {
  const a = getAccount();
  // The offers are counted anew from every fetch: the search is as fresh as the later of the two
  const at = Math.max(a?.searchedAt ?? 0, a?.fetch.lastAt ?? 0);
  return {
    when: at ? whenText(at) : "",
    next: a?.fetch.nextAt ? whenText(a.fetch.nextAt) : "",
    left: a?.last?.left ?? 0,
    of: a?.last?.of ?? a?.adverts ?? 0,
  };
}

export function toMap(list: string[]): Picked {
  const m: Picked = {};
  list.forEach((x) => (m[x] = true));
  return m;
}
function keys(m: Picked, order: string[]): string[] {
  return order.filter((x) => m[x]);
}
export function roleLabel(r: string): string {
  return ROLE_LABEL[r] || r;
}

/** The search the first run starts from: what the CV said, and nothing narrowed beyond it */
export function startSearch(): Search {
  const cv = fromCv();
  return { techs: cv.techs.slice(), all: false, roles: toMap(cv.roles), levels: toMap(cv.level ? [cv.level] : []), remote: true, hybrid: true, office: true, cities: toMap(cv.city ? [cv.city] : []), minPay: 0, noPay: false, contracts: {}, langs: { ...cv.langs }, excl: [] };
}

function whereText(remote: boolean, hybrid: boolean, office: boolean, cities: string[]): string {
  const place = cities.length ? cities.join(", ") : "każde miasto";
  const onsite = hybrid && office ? place : hybrid ? "hybrydowo: " + place : office ? "w biurze: " + place : "";
  return [remote ? "zdalnie" : "", onsite].filter(Boolean).join(" lub ") || "nigdzie";
}

export type Line = { label: string; value: string; cv: boolean };

/** The eight lines of the sheet for a search: name, value in words, whether it is what the CV said */
export function describe(st: Search) {
  const cv = fromCv();
  const lvOn = keys(st.levels, LEVELS);
  const roleOn = keys(st.roles, ROLES);
  const cityOn = keys(st.cities, cityList(st));
  const langOn = LANGS.filter((l) => st.langs[l]);
  // "From the CV" is said only of what the CV did say: a point it left empty is nobody's
  const same = (a: string[], b: string[]) => b.length > 0 && a.length === b.length && a.every((x) => b.indexOf(x) >= 0);
  const langTxt = langOn.map((l) => LANG_NAME[l] + (st.langs[l] < 7 ? " " + LEVEL_NAME[st.langs[l]] : "")).join(", ") || "żaden";
  const langCv = langOn.length > 0 && langOn.length === Object.keys(cv.langs).length && langOn.every((l) => cv.langs[l] === st.langs[l]);
  const lines: Line[] = [
    { label: "Technologie", value: st.techs.length ? st.techs.join(st.all ? " i " : " lub ") : "dowolne", cv: same(st.techs, cv.techs) },
    { label: "Stanowisko", value: roleOn.map(roleLabel).join(", ") || "dowolne", cv: same(roleOn, cv.roles) },
    { label: "Poziom", value: lvOn.join(", ") || "dowolny", cv: same(lvOn, cv.level ? [cv.level] : []) },
    { label: "Gdzie", value: whereText(st.remote, st.hybrid, st.office, cityOn), cv: st.remote && st.hybrid && st.office && same(cityOn, cv.city ? [cv.city] : []) },
    { label: "Stawka", value: st.minPay ? "od " + fmt(st.minPay) + " zł" + (st.noPay ? " lub bez stawki" : "") : "bez limitu", cv: false },
    { label: "Umowa", value: st.contracts.b2b && st.contracts.uop ? "B2B lub umowa o pracę" : st.contracts.b2b ? "B2B" : st.contracts.uop ? "umowa o pracę" : "dowolna", cv: false },
    { label: "Język", value: langTxt, cv: langCv },
    { label: "Nie chcę", value: st.excl.join(", ") || "nic", cv: false },
  ];
  return { lines, lvOn, roleOn, cityOn, langOn };
}

/** Dictionary names that contain the typed text, those that start with it first */
export function lookup(text: string, skip: string[]): string[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  return techsNow()
    .map((t) => ({ n: t, at: t.toLowerCase().indexOf(q) }))
    .filter((x) => x.at >= 0 && skip.indexOf(x.n) < 0)
    .sort((a, b) => Number(a.at > 0) - Number(b.at > 0))
    .slice(0, 6)
    .map((x) => x.n);
}

/** The search in a few words, at the top of the sheet: "Senior · React, TypeScript" */
export function searchName(st: Search): string {
  const { lvOn, roleOn } = describe(st);
  return [lvOn.join(", "), st.techs.slice(0, 2).join(", ") || roleOn.map(roleLabel).slice(0, 2).join(", ") || "każda oferta IT"].filter(Boolean).join(" · ");
}

/** The search as the line above the offers says it: "Senior · React lub TypeScript · zdalnie lub Kraków" */
export function searchLine(st: Search): string {
  const { lines, lvOn, roleOn } = describe(st);
  const what = st.techs.length ? lines[0].value : roleOn.map(roleLabel).join(", ") || "każda oferta IT";
  return [lvOn.join(", "), what, lines[3].value].filter(Boolean).join(" · ");
}

/**
 * What outlives the view, so a trip to the search and back loses nothing:
 * the search being edited, the search as last saved, and how far the first run's walk got.
 */
export type Store = {
  draft: Search;
  saved: Search;
  /** The first run: the point you are on and the points already looked at */
  sel: number;
  done: Record<number, true>;
};

export function loadStore(): Store {
  const account = getAccount();
  const picks = fromCv().techs;
  let draft = account?.draft ?? account?.search ?? startSearch();
  // Until the first search has run, the technologies follow the analysis: ticked differently there, they start again here
  const seed = account?.seed;
  if (account?.draft && !account.searchedAt && seed && seed.join("\n") !== picks.join("\n")) draft = { ...draft, techs: picks.slice() };
  return { draft, saved: account?.search ?? startSearch(), sel: account?.sel ?? 0, done: account?.done ?? {} };
}

export function keepStore(patch: Partial<Pick<Store, "draft" | "sel" | "done">>): void {
  update({ ...patch, seed: fromCv().techs });
}

/** The search is run with what the sheet says: from now on that is the saved search */
export function saveSearch(draft: Search): void {
  update({ draft, search: draft });
}
