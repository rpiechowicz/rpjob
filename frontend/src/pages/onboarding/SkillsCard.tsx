import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";

import type { CvAnalysis, CvWhere } from "@/api";
import DecryptedText from "@/components/bits/DecryptedText";
import { plural } from "@/format";

/** The areas, in the order of a CV; on screen sorted by the longest experience in each */
const GROUPS: Record<string, { name: string; color: string }> = {
  frontend: { name: "Frontend", color: "#4460F0" },
  backend: { name: "Backend i języki", color: "#7B5CFF" },
  api: { name: "API i architektura", color: "#2BB3C0" },
  data: { name: "Bazy danych", color: "#F0A35E" },
  cloud: { name: "Cloud i DevOps", color: "#3FB27F" },
  testing: { name: "Testy", color: "#E86FA5" },
  mobile: { name: "Mobile", color: "#5BA8F5" },
  ai: { name: "Dane i AI", color: "#D4B44A" },
  network: { name: "Sieci", color: "#38BDF8" },
  infra: { name: "Systemy i infrastruktura", color: "#A3E635" },
  security: { name: "Bezpieczeństwo", color: "#F87171" },
  embedded: { name: "Embedded", color: "#C084FC" },
  erp: { name: "SAP i ERP", color: "#F59E0B" },
  tools: { name: "Narzędzia", color: "#9CA3AD" },
  other: { name: "Inne", color: "#6E7580" },
};
const COLLAPSE = { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] as const };
const SHOWN = 12;
/** How many technologies the first search takes */
export const MAX_FOCUS = 6;

/** "Nexio Management at Benefit Systems" -> "Nexio Management", "Inwestor Group Sp. z o.o." -> "Inwestor Group" */
export const shortCompany = (c: string) =>
  c
    .replace(/\s+(?:at|@)\s+.+$/i, "")
    .replace(/,?\s+(?:sp\.?\s*z\s*o\.?\s*o\.?|s\.?\s*a\.?|sp\.?\s*k\.?|gmbh|ltd\.?|inc\.?|llc)$/i, "")
    .trim() || c;

export const yearsText = (y: number) => `${y} ${plural(y, ["rok", "lata", "lat"])}`;

/** 38 -> "3 lata 2 mies.", 11 -> "11 mies." */
export function monthsText(m: number): string {
  const y = Math.floor(m / 12);
  const r = m % 12;
  if (!y) return `${r} mies.`;
  return r ? `${yearsText(y)} ${r} mies.` : yearsText(y);
}

type Item = {
  name: string;
  group: string;
  months: number;
  namedMonths: number;
  years: number;
  dated: boolean;
  sources: string[];
  listedIn: string[];
  where: CvWhere[];
  impliedBy: string[];
  current: boolean;
  last: string;
};

function items(a: CvAnalysis): Item[] {
  const dated: Item[] = a.skills.map((s) => ({
    name: s.name,
    group: s.group ?? "other",
    months: s.months,
    namedMonths: s.named_months ?? s.months,
    years: s.years,
    dated: true,
    sources: s.sources,
    listedIn: s.listed_in ?? [],
    where: s.where ?? [],
    impliedBy: s.implied_by ?? [],
    current: s.current,
    last: s.last,
  }));
  const info = a.no_dates_info ?? a.no_dates.map((name) => ({ name, group: "other", listed_in: [] as string[] }));
  const undated: Item[] = info.map((s) => ({
    name: s.name,
    group: s.group,
    months: 0,
    namedMonths: 0,
    years: 0,
    dated: false,
    sources: [],
    listedIn: s.listed_in,
    where: [],
    impliedBy: [],
    current: false,
    last: "",
  }));
  return [...dated, ...undated];
}

function Chevron() {
  return (
    <svg className="sk-chev" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function Star({ on }: { on: boolean }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill={on ? "#F5C451" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />
    </svg>
  );
}

/** One skill: name, bar, years, star; opens to where it was used and where else the CV names it */
function Row({ it, max, star, full, onStar, open, onOpen, index }: { it: Item; max: number; star: boolean; full: boolean; onStar: () => void; open: boolean; onOpen: () => void; index: number }) {
  const id = `sk-${it.name.replace(/\W+/g, "-")}`;
  return (
    <li className={`sk-row${open ? " open" : ""}`} style={{ animationDelay: `${Math.min(index, 14) * 35}ms` }}>
      <button type="button" className="sk-row-main" aria-expanded={open} aria-controls={id} onClick={onOpen}>
        <span className="sk-name">
          <b>
            <DecryptedText text={it.name} animateOn="view" sequential revealDirection="start" speed={26} />
          </b>
          {it.current && <em className="sk-tag now">teraz</em>}
          {it.impliedBy.length > 0 && <em className="sk-tag">z {it.impliedBy[0]}</em>}
          {!it.dated && <em className="sk-tag muted">bez dat</em>}
        </span>
        <span className="an-ybar">
          {it.dated && (
            <span
              style={{
                width: `${Math.max(4, Math.round((it.months / max) * 100))}%`,
                animationDelay: `${Math.min(index, 14) * 35}ms`,
                background: star ? "linear-gradient(90deg, #4460F0, #A9B8FF)" : "linear-gradient(90deg, #3A4256, #59627A)",
              }}
            />
          )}
        </span>
        <span className="sk-years">{it.dated ? (it.years ? yearsText(it.years) : `${it.months} mies.`) : "–"}</span>
        <Chevron />
      </button>
      <button
        type="button"
        className="an-star"
        aria-pressed={star}
        aria-disabled={!star && full}
        title={!star && full ? `Masz już ${MAX_FOCUS}: usuń jedną z wyszukiwania` : undefined}
        aria-label={star ? `Nie szukam w ${it.name}` : `Szukam pracy w ${it.name}`}
        style={{ color: star ? "#F5C451" : "#5C6370" }}
        onClick={onStar}
      >
        <Star on={star} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div id={id} className="sk-detail" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={COLLAPSE}>
            <div className="sk-detail-in">
              {it.where.length > 0 ? (
                <ul className="sk-where">
                  {it.where.map((w, i) => (
                    <li key={i}>
                      <span className="co">
                        <b>{shortCompany(w.company || w.role)}</b>
                        {w.company && w.role && <span>{w.role}</span>}
                      </span>
                      <span className="dt">{w.dates}</span>
                      <span className="mo">{monthsText(w.months)}</span>
                      <span className={`how ${w.how}`}>{w.how === "named" ? "wprost" : `przez ${w.via ?? it.impliedBy[0] ?? "inne"}`}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="sk-meta">Bez dat: nie ma tego przy żadnym stanowisku. W profilu trafi bez lat, poprawisz w następnym kroku.</p>
              )}
              <p className="sk-meta">
                {it.listedIn.length ? <>{it.dated ? "W CV także" : "W CV"}: {it.listedIn.join(", ")}</> : it.dated ? "Nie ma w sekcji Umiejętności" : null}
                {it.dated && <> · {it.current ? "używasz teraz" : `ostatnio ${it.last}`}</>}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

/** What the descriptions say besides technologies (ways of working, domains), with where from */
function Phrases({ list }: { list: { key: string; name: string; sources: string[] }[] }) {
  return (
    <ul className="sk-phrases">
      {list.map((c, i) => (
        <li key={c.key} style={{ animationDelay: `${i * 35}ms` }}>
          <b>{c.name}</b>
          <span>{c.sources.map(shortCompany).join(", ")}</span>
        </li>
      ))}
    </ul>
  );
}

type Group = { key: string; name: string; color: string; items: Item[]; months: number; phrases?: { key: string; name: string; sources: string[] }[] };

export function SkillsCard({ a, stars, onStar }: { a: CvAnalysis; stars: Set<string>; onStar: (name: string) => void }) {
  const all = useMemo(() => items(a), [a]);
  const max = Math.max(1, a.total_years * 12, ...all.map((s) => s.months));
  const groups = useMemo<Group[]>(() => {
    const by = new Map<string, Item[]>();
    for (const it of all) by.set(it.group, [...(by.get(it.group) ?? []), it]);
    for (const list of by.values()) list.sort((x, y) => Number(y.dated) - Number(x.dated) || y.months - x.months);
    const out: Group[] = [...by].map(([key, list]) => ({
      key,
      ...(GROUPS[key] ?? GROUPS.other),
      items: list,
      months: Math.max(0, ...list.map((s) => s.months)),
    }));
    out.sort((x, y) => y.months - x.months || y.items.length - x.items.length);
    if (a.competences?.length) out.push({ key: "competences", name: "Kompetencje z opisów", color: "#CDB4FF", items: [], months: 0, phrases: a.competences });
    if (a.domains?.length) out.push({ key: "domains", name: "Branże i systemy", color: "#8FE3BC", items: [], months: 0, phrases: a.domains });
    return out;
  }, [all, a.competences, a.domains]);

  const [mode, setMode] = useState<"groups" | "years">("groups");
  // Every area closed at first: their headers show the best of each
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [detail, setDetail] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  const dated = all.filter((s) => s.dated);
  const undated = all.filter((s) => !s.dated);
  const named = all.length + a.checks.reduce((n, c) => n + c.names.length, 0);
  const byYears = [...dated].sort((x, y) => y.months - x.months);
  const full = stars.size >= MAX_FOCUS;
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const row = (it: Item, i: number) => (
    <Row key={it.name} it={it} max={max} index={i} star={stars.has(it.name)} full={full} onStar={() => onStar(it.name)} open={detail === it.name} onOpen={() => setDetail((d) => (d === it.name ? null : it.name))} />
  );

  return (
    <div className="an-card an-skills an-res" style={{ animationDelay: "120ms" }}>
      <div className="sk-head">
        <div className="sk-title">
          <b>Umiejętności z CV</b>
          <span>Z dat przy stanowiskach i z sekcji Umiejętności</span>
        </div>
        <div className="sk-seg" role="group" aria-label="Układ listy">
          {(
            [
              ["groups", "Obszary", <path key="g" d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z" />],
              ["years", "Lata", <path key="y" d="M3 21h18M7 17V9M12 17V4M17 17v-5" />],
            ] as const
          ).map(([k, label, icon]) => (
            <button
              key={k}
              type="button"
              aria-pressed={mode === k}
              onClick={() => {
                setMode(k);
                setDetail(null);
              }}
            >
              {mode === k && <motion.span layoutId="sk-seg-pill" className="sk-seg-pill" transition={{ type: "spring", stiffness: 520, damping: 40 }} />}
              <span className="sk-seg-in">
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  {icon}
                </svg>
                {label}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="sk-stats">
        <div>
          <b>{named}</b>
          <span>{plural(named, ["znaleziona", "znalezione", "znalezionych"])}</span>
        </div>
        <div>
          <b>{dated.length}</b>
          <span>z latami pracy</span>
        </div>
        <div>
          <b>{undated.length}</b>
          <span>bez dat</span>
        </div>
      </div>

      {mode === "groups" ? (
        <div className="sk-groups">
          {groups.map((g) => {
            const isOpen = open.has(g.key);
            const peek = g.phrases ? g.phrases.map((p) => p.name) : g.items.slice(0, 3).map((s) => (s.dated ? `${s.name} ${s.years ? yearsText(s.years) : `${s.months} mies.`}` : s.name));
            const count = g.phrases ? g.phrases.length : g.items.length;
            return (
              <section key={g.key} className={`sk-group${isOpen ? " open" : ""}`} aria-labelledby={`skg-${g.key}`}>
                <button type="button" id={`skg-${g.key}`} className="sk-group-h" aria-expanded={isOpen} onClick={() => toggle(g.key)}>
                  <i className="sk-dot" style={{ background: g.color }} />
                  <b>{g.name}</b>
                  <span className="sk-count">{count}</span>
                  <span className="sk-peek">{peek.join(" · ")}</span>
                  <Chevron />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div className="sk-group-b" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={COLLAPSE}>
                      {g.phrases ? (
                        <>
                          <p className="sk-note">
                            {g.key === "competences"
                              ? "Z opisów stanowisk i sekcji, regułami: nie wpływają na dopasowanie, pokazują, czym się wyróżniasz."
                              : "Jakie systemy budowałeś: z opisów stanowisk i projektów."}
                          </p>
                          <Phrases list={g.phrases} />
                        </>
                      ) : (
                        <ul className="sk-list">{g.items.map(row)}</ul>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          <ul className="sk-list flat">{byYears.slice(0, more ? byYears.length : SHOWN).map(row)}</ul>
          {byYears.length > SHOWN && (
            <button type="button" className="sk-more" aria-expanded={more} onClick={() => setMore((v) => !v)}>
              {more ? "Pokaż mniej" : `Pokaż wszystkie (${byYears.length})`}
              <Chevron />
            </button>
          )}
          {undated.length > 0 && (
            <div className="an-noyears">
              <span>Bez dat:</span>
              {undated.map((s) => (
                <span key={s.name} title={s.listedIn.join(", ")}>
                  {s.name}
                </span>
              ))}
            </div>
          )}
        </>
      )}

      {!!a.weak?.length && (
        <p className="an-weak">
          Tylko wzmianka, bez lat: {a.weak.map((w) => `${w.name} (${w.sources.map(shortCompany).join(", ")})`).join(", ")}. Np. „integrated with a PHP backend” to
          jeszcze nie praca w PHP.
        </p>
      )}
    </div>
  );
}

const CHIPS_SHOWN = 14;

/**
 * The first search: every technology from the CV as a chip, in a steady order (what the CV names the
 * longest first, a year's head start for what is used now; what only follows from a framework and the
 * undated after). The chosen ones are filled; a click takes one in or out, up to six.
 */
export function FocusCard({ a, stars, onStar }: { a: CvAnalysis; stars: Set<string>; onStar: (name: string) => void }) {
  const all = useMemo(
    () =>
      items(a).sort(
        (x, y) =>
          Number(y.dated) - Number(x.dated) ||
          Number(x.impliedBy.length > 0) - Number(y.impliedBy.length > 0) ||
          y.namedMonths + (y.current ? 12 : 0) - (x.namedMonths + (x.current ? 12 : 0)) ||
          y.months - x.months,
      ),
    [a],
  );
  const [more, setMore] = useState(false);
  const full = stars.size >= MAX_FOCUS;
  // The first chips, and every chosen one wherever it stands
  const shown = more ? all : all.filter((it, k) => k < CHIPS_SHOWN || stars.has(it.name));
  const hidden = all.length - shown.length;
  return (
    <div className="an-card an-focus an-res" style={{ animationDelay: "60ms" }}>
      <div className="fc-head">
        <div className="fc-t">
          <b>Twoje pierwsze wyszukiwanie</b>
          <small>Wybierz do {MAX_FOCUS} technologii, w których chcesz pracować.</small>
        </div>
        <span className={`fc-count${full ? " full" : ""}`} aria-live="polite">
          <b>{stars.size}</b> z {MAX_FOCUS}
        </span>
      </div>
      <div className="fc-chips" role="group" aria-label="Technologie do wyszukiwania">
        {shown.map((it) => {
          const on = stars.has(it.name);
          const off = !on && full;
          return (
            <button
              key={it.name}
              type="button"
              className={`fc-chip${on ? " on" : ""}`}
              aria-pressed={on}
              aria-disabled={off}
              title={off ? `Masz już ${MAX_FOCUS}: odznacz którąś, żeby wybrać tę` : undefined}
              onClick={() => !off && onStar(it.name)}
            >
              <span className="fc-mark" aria-hidden="true">
                {on ? (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                ) : (
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                )}
              </span>
              {it.name}
              {it.dated && <em>{it.years ? yearsText(it.years) : `${it.months} mies.`}</em>}
            </button>
          );
        })}
        {(hidden > 0 || more) && (
          <button type="button" className="fc-more" aria-expanded={more} onClick={() => setMore((v) => !v)}>
            {more ? "Mniej" : `+${hidden} więcej`}
          </button>
        )}
      </div>
    </div>
  );
}
