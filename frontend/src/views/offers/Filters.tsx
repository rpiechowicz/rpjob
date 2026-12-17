import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router";

import { fmt, plural } from "@/ui/format";
import { PATHS } from "@/ui/Shell";

import { type Offer, searchFacts } from "./data";
import { both, levelsOf, type Narrow, NONE, passes, picked } from "./narrow";
import { Requirements } from "./Wants";

type Props = {
  /** What the panel has picked, and what the words in the field ask for beside it */
  pick: Narrow;
  typed: Narrow;
  /** The offers the filters work on: all but the rejected */
  offers: Offer[];
  onPick: (f: Narrow) => void;
};
type Many = "modes" | "levels" | "contracts" | "towns" | "portals" | "techs";
type Chip = { key: string; name: string; n: number; on: boolean; flip: () => void };

const LEVELS = ["Intern", "Trainee", "Junior", "Mid", "Regular", "Senior", "Lead", "Expert", "Principal", "Manager"];
const PAYS = [15, 20, 25, 30];
const SCORES = [7, 8, 9];
const DAYS: [number, string][] = [
  [1, "1 dzień"],
  [3, "3 dni"],
  [7, "7 dni"],
  [14, "14 dni"],
];
const TOWNS = 6;
const TECHS = 10;

/** The values a group can take, the most common first */
function common(offers: Offer[], of: (o: Offer) => string[]): string[] {
  const n = new Map<string, number>();
  for (const o of offers) for (const v of new Set(of(o))) if (v) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pl")).map((x) => x[0]);
}

/**
 * The filters of the list, behind one button beside the field (the owner, 2026-12-03: "trzeba więcej opcji tu dać, jak można
 * filtrować to, co tu jest; wymagania to co innego"). Two tabs. "Filtry" hide offers of the list in hand for a while: the work
 * mode, the pay, the level, the contract, the score, the age, the city, the technologies, the portal, the agencies. In a group
 * any picked value is enough, and every chip says how many offers it would leave. "Wymagania" is the saved search itself, which
 * decides what gets into the list at all. The button counts the groups that are set. It closes on Escape and on a click outside.
 */
export function Filters({ pick, typed, offers, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"f" | "w">("f");
  const box = useRef<HTMLDivElement>(null);
  // The panel is on the page twice (under the title in one column, beside the field in two): each needs its own id
  const panelId = useId();
  const set = picked(pick);
  const wants = searchFacts().length;

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const groups = useMemo(() => {
    if (!open) return [];
    /** How many offers stay with this much of the panel changed */
    const left = (p: Partial<Narrow>) => {
      const f = both(typed, { ...pick, ...p });
      return offers.filter((o) => passes(o, f)).length;
    };
    const many = (k: Many, values: string[], name: (v: string) => string = (v) => v): Chip[] =>
      values.map((v) => {
        const on = pick[k].includes(v);
        // A technology narrows together with the others picked; in the other groups the values stand in for each other
        const alone = k === "techs" ? [...pick.techs.filter((x) => x !== v), v] : [v];
        return { key: v, name: name(v), n: left({ [k]: alone }), on, flip: () => onPick({ ...pick, [k]: on ? pick[k].filter((x) => x !== v) : [...pick[k], v] }) };
      });
    const one = (k: "min" | "score" | "days", v: number, name: string): Chip => ({ key: `${k}${v}`, name, n: left({ [k]: v }), on: pick[k] === v, flip: () => onPick({ ...pick, [k]: pick[k] === v ? 0 : v }) });
    const flag = (k: "withPay" | "noAgency", name: string): Chip => ({ key: k, name, n: left({ [k]: true }), on: pick[k], flip: () => onPick({ ...pick, [k]: !pick[k] }) });

    const levels = common(offers, levelsOf).sort((a, b) => (LEVELS.indexOf(a) + 1 || 99) - (LEVELS.indexOf(b) + 1 || 99));
    const towns = common(offers, (o) => o.cities);
    const techs = common(offers, (o) => o.mu.map((m) => m[0]));
    const keep = (all: string[], n: number, k: Many) => [...new Set([...all.slice(0, n), ...pick[k]])];
    // Wide groups take the panel's whole width; the short ones stand two in a row
    const out: [name: string, chips: Chip[], wide?: boolean][] = [
      ["Tryb pracy", many("modes", common(offers, (o) => [o.mode]))],
      ["Poziom", many("levels", levels)],
      ["Stawka", [...PAYS.map((v) => one("min", v * 1000, `od ${v} tys.`)), flag("withPay", "podana")], true],
      ["Umowa", many("contracts", ["B2B", "UoP"].filter((c) => offers.some((o) => o.pay.some((p) => p[1].includes(c)))))],
      ["Dopasowanie", SCORES.map((v) => one("score", v, `od ${v}`))],
      ["Dodane w ciągu", DAYS.map(([v, name]) => one("days", v, name)), true],
      ["Miasto", many("towns", keep(towns, TOWNS, "towns")), true],
      ["Technologie", many("techs", keep(techs, TECHS, "techs")), true],
      ["Portal", many("portals", common(offers, (o) => o.src.map((x) => x[0])))],
      ["Firma", [flag("noAgency", "bez agencji")]],
    ];
    return out.filter((g) => g[1].length);
  }, [open, pick, typed, offers, onPick]);

  const stay = useMemo(() => {
    const f = both(typed, pick);
    return offers.filter((o) => passes(o, f)).length;
  }, [typed, pick, offers]);

  return (
    <div className={`o-want${open ? " open" : ""}`} ref={box}>
      <button
        type="button"
        className="o-wantb w-f"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={set ? `Filtry, ustawionych: ${set}` : "Filtry"}
        title="Filtry"
        onClick={() => setOpen(!open)}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6h9 M17 6h3 M13 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M4 12h3 M11 12h9 M7 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M4 18h10 M18 18h2 M14 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z" />
        </svg>
        {set ? <span className="n">{set}</span> : null}
      </button>
      <div className="o-wantp fl" id={panelId} role="group" aria-label="Filtry listy i Twoje wymagania">
        <div className="h" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "f"} className={`t tb w-mono w-f${tab === "f" ? " on" : ""}`} onClick={() => setTab("f")}>
            FILTRY{set ? <span className="c">{set}</span> : null}
          </button>
          <button type="button" role="tab" aria-selected={tab === "w"} className={`t tb w-mono w-f${tab === "w" ? " on" : ""}`} onClick={() => setTab("w")}>
            WYMAGANIA<span className="c">{wants}</span>
          </button>
          <span className="ln" aria-hidden="true" />
          {tab === "f" ? (
            <button type="button" className="clr w-f" disabled={!set} onClick={() => onPick(NONE)}>
              Wyczyść
            </button>
          ) : (
            <Link to={PATHS.myRequirements} className="ed w-f" aria-label="Zmień wymagania" title="Zmień wymagania">
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </Link>
          )}
        </div>
        {tab === "f" ? (
          <>
            <div className="fl-body">
              {groups.map(([name, chips, wide]) => (
                <div key={name} className={`fl-g${wide ? " w" : ""}`} role="group" aria-label={name}>
                  <span className="fl-k w-mono">{name}</span>
                  <span className="fl-v">
                    {chips.map((c) => (
                      <button key={c.key} type="button" className={`fl-c w-f${c.on ? " on" : c.n ? "" : " zero"}`} aria-pressed={c.on} onClick={c.flip}>
                        {c.name}
                        <span className="k w-mono">{c.n}</span>
                      </button>
                    ))}
                  </span>
                </div>
              ))}
            </div>
            <p className="hint">
              Zostaje <b>{`${fmt(stay)} z ${fmt(offers.length)}`}</b> {plural(offers.length, ["oferty", "ofert", "ofert"])}
            </p>
          </>
        ) : (
          <>
            <p className="fl-note">Zapisane wyszukiwanie: decyduje, które oferty w ogóle trafiają na listę.</p>
            <Requirements />
          </>
        )}
      </div>
    </div>
  );
}
