/**
 * Narrowing the list for a moment, by words typed into one field ("zdalnie 25k react kraków"). Plain rules, no guessing:
 * a word is a work mode, a pay, a city, a portal or a technology the offers name, or else it is looked for in titles and
 * companies. It never changes the saved requirements: it only hides offers while the words stay in the field.
 */

import { offersNow, type Offer } from "./data";

export type Narrow = {
  mode: "" | "zdalnie" | "hybrydowo";
  /** The least top of the pay range, in zł; 0: any */
  min: number;
  withPay: boolean;
  noAgency: boolean;
  city: string;
  portal: string;
  techs: string[];
  /** Words looked for in the title and the company, already folded (lower case, no diacritics) */
  text: string;
  /** What the filters' panel picks. In a group any of the picked values is enough; the groups all have to hold */
  modes: string[];
  levels: string[];
  contracts: string[];
  towns: string[];
  portals: string[];
  /** The least score; 0: any */
  score: number;
  /** Put on the portal at most this many days ago; 0: any time */
  days: number;
};

/** One word as it was understood: what kind of thing it is, what it means, and the words it came from */
export type Token = [kind: string, value: string, words: string];

export const NONE: Narrow = { mode: "", min: 0, withPay: false, noAgency: false, city: "", portal: "", techs: [], text: "", modes: [], levels: [], contracts: [], towns: [], portals: [], score: 0, days: 0 };

const PORTALS: [prefix: string, name: string][] = [
  ["justjoin", "JustJoin.it"],
  ["jjit", "JustJoin.it"],
  ["nofluff", "No Fluff Jobs"],
  ["nfj", "No Fluff Jobs"],
  ["solid", "solid.jobs"],
];

/** Lower case, no diacritics: "Kraków" and "krakow" are one word */
export function fold(s: string): string {
  return s.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
const flat = (s: string) => fold(s).replace(/[.\s-]/g, "");

/** The cities and technologies the offers name: what a typed word can be recognised as */
function dictionary(list: Offer[]) {
  const cities = new Set<string>();
  const techs = new Set<string>();
  for (const o of list) {
    o.cities.forEach((c) => cities.add(c));
    o.mu.forEach((m) => techs.add(m[0]));
    o.ni.forEach((m) => techs.add(m[0]));
  }
  return { cities: [...cities], techs: [...techs] };
}

/** What the typed words ask for */
export function parse(typed: string): { f: Narrow; toks: Token[] } {
  const f: Narrow = { ...NONE, techs: [] };
  const toks: Token[] = [];
  const rest: string[] = [];
  const { cities, techs } = dictionary(offersNow());
  let s = ` ${fold(typed).replace(/[,;]+/g, " ")} `;
  // "od 25", "25 tys", "25k" are all one word
  s = s.replace(/\sod\s+(\d)/g, " od$1").replace(/(\d{2})\s*(tys\w*|k)(?=\s)/g, "$1k");
  if (/\sbez agencj\w*\s/.test(s)) {
    f.noAgency = true;
    toks.push(["Agencje", "bez agencji", "bez agencji"]);
    s = s.replace(/\sbez agencj\w*\s/, " ");
  }
  if (/\sz (podana )?stawk\w*\s/.test(s)) {
    f.withPay = true;
    toks.push(["Stawka", "podana w ogłoszeniu", "z podaną stawką"]);
    s = s.replace(/\sz (podana )?stawk\w*\s/, " ");
  }
  for (const w of s.trim().split(/\s+/).filter(Boolean)) {
    if (/^(zdaln\w*|remote)$/.test(w)) {
      f.mode = "zdalnie";
      toks.push(["Tryb", "zdalnie", w]);
      continue;
    }
    if (/^hybryd\w*$/.test(w)) {
      f.mode = "hybrydowo";
      toks.push(["Tryb", "hybrydowo", w]);
      continue;
    }
    const pay = w.match(/^(?:od)?(\d{2})k?\+?$/);
    if (pay && +pay[1] >= 10 && +pay[1] <= 60) {
      f.min = +pay[1] * 1000;
      toks.push(["Stawka", `od ${pay[1]} tys. zł`, w]);
      continue;
    }
    const city = w.length >= 3 && cities.find((c) => fold(c) === w || (w.length >= 4 && fold(c).startsWith(w)));
    if (city) {
      f.city = city;
      toks.push(["Miasto", city, w]);
      continue;
    }
    const portal = PORTALS.find(([p]) => w.startsWith(p));
    if (portal) {
      f.portal = portal[1];
      toks.push(["Portal", portal[1], w]);
      continue;
    }
    const tech = techs.find((t) => flat(t) === flat(w) || flat(t) === `${flat(w)}js`);
    if (tech) {
      if (!f.techs.includes(tech)) f.techs.push(tech);
      toks.push(["Technologia", tech, w]);
      continue;
    }
    rest.push(w);
  }
  if (rest.length) {
    f.text = rest.join(" ");
    toks.push(["W tytule lub firmie", `„${rest.join(" ")}”`, rest.join(" ")]);
  }
  return { f, toks };
}

/** True when the offer stays while these words are in the field */
export function passes(o: Offer, f: Narrow): boolean {
  if (f.mode && o.mode !== f.mode) return false;
  if (f.min && !(o.top >= f.min)) return false;
  if (f.withPay && !o.pay.length) return false;
  if (f.noAgency && o.ag) return false;
  if (f.city && !o.cities.includes(f.city)) return false;
  if (f.portal && !o.src.some((x) => x[0] === f.portal)) return false;
  if (f.techs.length && !f.techs.every((t) => o.mu.some((m) => m[0] === t) || o.ni.some((m) => m[0] === t))) return false;
  if (f.modes.length && !f.modes.includes(o.mode)) return false;
  if (f.levels.length && !levelsOf(o).some((l) => f.levels.includes(l))) return false;
  // An advert that names no pay names no contract either: it stays, as nothing says it is another kind
  if (f.contracts.length && o.pay.length && !o.pay.some((p) => f.contracts.some((c) => p[1].includes(c)))) return false;
  if (f.towns.length && !o.cities.some((c) => f.towns.includes(c))) return false;
  if (f.portals.length && !o.src.some((x) => f.portals.includes(x[0]))) return false;
  if (f.score && !(o.s >= f.score)) return false;
  if (f.days && !(o.d <= f.days)) return false;
  if (f.text) {
    const hay = fold(`${o.t} ${o.c}`);
    if (!f.text.split(" ").every((w) => hay.includes(w))) return false;
  }
  return true;
}

export function narrowed(f: Narrow): boolean {
  return !!(f.mode || f.min || f.withPay || f.noAgency || f.city || f.portal || f.techs.length || f.text) || picked(f) > 0;
}

/** The levels an advert names ("Mid, Senior" is two) */
export function levelsOf(o: Offer): string[] {
  return o.lv ? o.lv.split(", ") : [];
}

/** How many of the panel's groups are set: the number on its button */
export function picked(f: Narrow): number {
  return (
    +!!f.modes.length + +!!(f.min || f.withPay) + +!!f.levels.length + +!!f.contracts.length + +!!f.score + +!!f.days + +!!f.towns.length + +!!f.techs.length + +!!f.portals.length + +f.noAgency
  );
}

/** The typed words and the panel together: an offer has to pass both */
export function both(a: Narrow, b: Narrow): Narrow {
  return {
    ...a,
    min: Math.max(a.min, b.min),
    withPay: a.withPay || b.withPay,
    noAgency: a.noAgency || b.noAgency,
    techs: [...new Set([...a.techs, ...b.techs])],
    modes: b.modes,
    levels: b.levels,
    contracts: b.contracts,
    towns: b.towns,
    portals: b.portals,
    score: b.score,
    days: b.days,
  };
}

/** Words to try, shown under the empty field, each with how many offers it would leave */
export const TRY: [words: string, f: Partial<Narrow>][] = [
  ["zdalnie", { mode: "zdalnie" }],
  ["od 25k", { min: 25_000 }],
  ["bez agencji", { noAgency: true }],
];
