import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { api, type Draft, draftOf, EMPTY_DRAFT, type Preview, type SavedSearch, sameDraft, type Step } from "@/api";
import * as I from "@/components/Icons";
import { num, payText, plural, roleLabel, whenText, whereText, zl } from "@/format";

const LEVELS = ["Junior", "Mid", "Senior", "Lead"];
const CONTRACTS = [
  ["b2b", "B2B"],
  ["uop", "Umowa o pracę"],
] as const;
const PICKS = [15000, 20000, 25000, 30000];
/** Cities shown before "Więcej miast" (the most offers first; a picked one is always shown) */
const CITIES_SHOWN = 8;
const POPULAR = 12;

type SetDraft = (patch: Partial<Draft>) => void;

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function toggle(list: string[], x: string): string[] {
  return list.includes(x) ? list.filter((y) => y !== x) : [...list, x];
}

const offers = (n: number) => plural(n, ["oferta", "oferty", "ofert"]);

/**
 * "Czego szukasz?": the search set up first, counted live, and only then the results.
 * Technologies (and roles) in one field, the criteria in cards, the saved searches under them;
 * at the side what it finds, step by step, what to loosen, and "Pokaż oferty", which saves the
 * search and opens its results. Where the side drops below the form, a bar at the bottom keeps
 * the count and the button in reach.
 */
export function SearchPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [loaded, setLoaded] = useState(false);
  const saved = useQuery({ queryKey: ["searches"], queryFn: api.searches });

  // Opened from a result list ("Zmień kryteria"): that search; else the last one used
  useEffect(() => {
    if (loaded || !saved.data) return;
    const wanted = Number(params.get("search")) || null;
    const s = saved.data.items.find((x) => x.id === wanted) ?? saved.data.items[0];
    if (s) setDraft(draftOf(s));
    setLoaded(true);
  }, [saved.data, loaded, params]);

  const asked = useDebounced(draft, 120);
  const preview = useQuery({
    queryKey: ["preview", asked],
    queryFn: () => api.preview(asked),
    placeholderData: keepPreviousData,
    enabled: loaded,
  });
  const save = useMutation({
    mutationFn: api.saveSearch,
    onSuccess: (s) => {
      qc.invalidateQueries({ queryKey: ["searches"] });
      navigate(`/oferty?search=${s.id}`);
    },
  });

  const set: SetDraft = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const p = preview.data;
  const show = () => save.mutate(draft);

  return (
    <>
      <div className="wrap sp">
        <main className="sp-main">
          <header className="intro">
            <h1>Czego szukasz?</h1>
            <p>
              {p ? `Przeszukamy ${num(p.base)} ${plural(p.base, ["ofertę", "oferty", "ofert"])} IT z całej Polski i zdalnych.` : "Liczę oferty…"} Przy każdej opcji widać od
              razu, ile ofert zostanie.
            </p>
          </header>

          <SearchField draft={draft} preview={p} set={set} />

          <div className="cards">
            <RoleCard draft={draft} preview={p} set={set} />
            <LevelCard draft={draft} preview={p} set={set} />
            <ContractCard draft={draft} preview={p} set={set} />
            <WhereCard draft={draft} preview={p} set={set} />
            <PayCard draft={draft} preview={p} set={set} />
          </div>

          <Saved items={saved.data?.items} draft={draft} onLoad={(s) => setDraft(draftOf(s))} />
        </main>

        <aside className="sp-side" aria-label="Twoje wyszukiwanie">
          <Summary draft={draft} preview={p} error={preview.error} set={set} saving={save.isPending} saveError={save.error} onShow={show} />
        </aside>
      </div>

      {p && (
        <div className="mbar">
          <span className="n">
            <b key={p.total} className="pop">
              {num(p.total)}
            </b>
            <span>{plural(p.total, ["oferta pasuje", "oferty pasują", "ofert pasuje"])}</span>
          </span>
          <button type="button" className="cta" disabled={!p.total || save.isPending} onClick={show}>
            <span>Pokaż</span>
            <I.Arrow size={17} stroke={2.4} />
          </button>
        </div>
      )}
    </>
  );
}

/** One criterion's card: icon, title, and at the right "dowolne" or a way to clear it */
function Card(props: { id: string; icon: ReactNode; title: string; picked: boolean; any: string; onClear: () => void; span?: boolean; children: ReactNode }) {
  return (
    <section className={`card${props.span ? " span" : ""}`} aria-labelledby={props.id}>
      <div className="card-h">
        {props.icon}
        <h2 id={props.id}>{props.title}</h2>
        <div className="card-act">
          {props.picked ? (
            <button type="button" className="reset" onClick={props.onClear}>
              Wyczyść
            </button>
          ) : (
            <span className="any">{props.any}</span>
          )}
        </div>
      </div>
      {props.children}
    </section>
  );
}

type CardProps = { draft: Draft; preview?: Preview; set: SetDraft };

type Sug = { key: string; kind: "tech" | "role"; name: string; label: string; count: number; at: number };

/** Technologies (and roles) as tokens, typed with suggestions counted live; the popular ones under it */
function SearchField({ draft, preview, set }: CardProps) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const techs = preview?.facets.techs ?? [];
  const ql = q.trim().toLowerCase();

  const sugs = useMemo<Sug[]>(() => {
    if (!ql) return [];
    const picked = new Set(draft.techs.map((t) => t.toLowerCase()));
    const out: Sug[] = [];
    for (const t of techs) {
      const at = t.name.toLowerCase().indexOf(ql);
      if (at >= 0 && !picked.has(t.name.toLowerCase())) out.push({ key: `t-${t.name}`, kind: "tech", name: t.name, label: t.name, count: t.count, at });
    }
    for (const r of preview?.facets.roles ?? []) {
      const label = roleLabel(r.name);
      const at = label.toLowerCase().indexOf(ql);
      if (at >= 0 && r.base > 0 && !draft.roles.includes(r.name)) out.push({ key: `r-${r.name}`, kind: "role", name: r.name, label, count: r.count, at });
    }
    // What starts with the typed text first, then by how many offers
    return out.sort((a, b) => Number(a.at > 0) - Number(b.at > 0) || b.count - a.count).slice(0, 7);
  }, [ql, techs, preview, draft.techs, draft.roles]);

  useEffect(() => setActive(0), [ql]);

  const pick = (s: Sug) => {
    if (s.kind === "tech") set({ techs: [...draft.techs, s.name] });
    else set({ roles: [...draft.roles, s.name] });
    setQ("");
    input.current?.focus();
  };
  const countOf = (name: string) => techs.find((t) => t.name.toLowerCase() === name.toLowerCase())?.count ?? 0;
  const popular = techs.filter((t) => t.count > 0 && !draft.techs.some((x) => x.toLowerCase() === t.name.toLowerCase())).slice(0, POPULAR);

  return (
    <div className="query">
      <div className="qbox">
        <div className="field" onClick={(e) => e.target === e.currentTarget && input.current?.focus()}>
          <span className="field-ico">
            <I.Search size={20} stroke={2.2} />
          </span>
          {draft.techs.map((t) => (
            <span key={t} className="tok">
              <span>{t}</span>
              <span className="mono">{num(countOf(t))}</span>
              <button type="button" className="x" aria-label={`Usuń ${t}`} onClick={() => set({ techs: draft.techs.filter((x) => x !== t) })}>
                <I.X size={13} stroke={2.6} />
              </button>
            </span>
          ))}
          <label className="sr" htmlFor="q">
            Technologia lub stanowisko
          </label>
          <input
            id="q"
            ref={input}
            value={q}
            autoComplete="off"
            spellCheck={false}
            role="combobox"
            aria-expanded={ql.length > 0}
            aria-controls="q-sugs"
            aria-activedescendant={sugs[active] ? `sug-${sugs[active].key}` : undefined}
            placeholder={draft.techs.length ? "Dodaj technologię" : "Technologia lub stanowisko, np. React, Python, DevOps"}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && sugs.length) {
                e.preventDefault();
                setActive((a) => (a + 1) % sugs.length);
              } else if (e.key === "ArrowUp" && sugs.length) {
                e.preventDefault();
                setActive((a) => (a - 1 + sugs.length) % sugs.length);
              } else if (e.key === "Enter" && sugs[active]) {
                e.preventDefault();
                pick(sugs[active]);
              } else if (e.key === "Escape") {
                setQ("");
              } else if (e.key === "Backspace" && !q && draft.techs.length) {
                set({ techs: draft.techs.slice(0, -1) });
              }
            }}
          />
          {draft.techs.length > 0 && (
            <div className="field-end">
              {draft.techs.length > 1 && (
                <div className="seg" role="radiogroup" aria-label="Jak łączyć technologie">
                  {[false, true].map((all) => (
                    <button
                      key={String(all)}
                      type="button"
                      role="radio"
                      aria-checked={draft.techs_all === all}
                      className={draft.techs_all === all ? "on" : ""}
                      title={all ? "Oferta wymaga wszystkich wybranych" : "Oferta ma którąkolwiek z wybranych"}
                      onClick={() => set({ techs_all: all })}
                    >
                      {all ? "Wszystkie" : "Dowolna"}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="clear" onClick={() => set({ techs: [], techs_all: false })}>
                Wyczyść
              </button>
            </div>
          )}
        </div>
        {ql && (
          <div id="q-sugs" role="listbox" className="menu">
            {sugs.map((s, i) => (
              <button
                key={s.key}
                id={`sug-${s.key}`}
                type="button"
                role="option"
                aria-selected={i === active}
                className={`opt${i === active ? " active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(s)}
              >
                <span className="ico">{s.kind === "tech" ? <I.Code size={14} stroke={2.2} /> : <I.Briefcase size={14} stroke={2.2} />}</span>
                <span className="lbl">
                  {s.label.slice(0, s.at)}
                  <b>{s.label.slice(s.at, s.at + ql.length)}</b>
                  {s.label.slice(s.at + ql.length)}
                </span>
                <span className="kind">{s.kind === "tech" ? "technologia" : "stanowisko"}</span>
                <span className="n">{num(s.count)}</span>
              </button>
            ))}
            {!sugs.length && <div className="empty">Nie ma takiej technologii w dzisiejszych ofertach. Sprawdź pisownię albo wybierz z popularnych.</div>}
          </div>
        )}
      </div>
      {popular.length > 0 && (
        <div className="popular">
          <span>Popularne</span>
          <div className="chips tight">
            {popular.map((t) => (
              <button key={t.name} type="button" className="chip sm" onClick={() => set({ techs: [...draft.techs, t.name] })}>
                <I.Plus size={12} stroke={2.6} />
                <span>{t.name}</span>
                <span className="mono">{num(t.count)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function RoleCard({ draft, preview, set }: CardProps) {
  const roles = (preview?.facets.roles ?? []).filter((r) => r.base > 0 || draft.roles.includes(r.name));
  return (
    <Card id="h-role" icon={<I.Briefcase size={20} />} title="Stanowisko" picked={draft.roles.length > 0} any="dowolne" onClear={() => set({ roles: [] })} span>
      <div className="chips">
        {roles.map((r) => {
          const on = draft.roles.includes(r.name);
          return (
            <button key={r.name} type="button" aria-pressed={on} className={`chip${on ? " on" : ""}${r.count ? "" : " zero"}`} onClick={() => set({ roles: toggle(draft.roles, r.name) })}>
              {on && <I.Check size={13} stroke={3} />}
              <span>{roleLabel(r.name)}</span>
              <span className="mono">{num(r.count)}</span>
            </button>
          );
        })}
        {!preview && <span className="skel" style={{ width: "100%", height: 80 }} />}
      </div>
    </Card>
  );
}

function LevelCard({ draft, preview, set }: CardProps) {
  return (
    <Card id="h-level" icon={<I.Chart size={20} />} title="Poziom" picked={draft.levels.length > 0} any="dowolny" onClear={() => set({ levels: [] })}>
      <div className="segm" style={{ "--n": LEVELS.length } as React.CSSProperties}>
        {LEVELS.map((lv) => {
          const on = draft.levels.includes(lv);
          const n = preview?.facets.levels.find((x) => x.name === lv)?.count ?? 0;
          return (
            <button key={lv} type="button" aria-pressed={on} className={on ? "on" : ""} onClick={() => set({ levels: toggle(draft.levels, lv) })}>
              <span className="lbl">{lv}</span>
              <span className="mono">{num(n)}</span>
            </button>
          );
        })}
      </div>
      <p className="foot">Junior obejmuje też staże, Senior poziom Expert.</p>
    </Card>
  );
}

function ContractCard({ draft, preview, set }: CardProps) {
  return (
    <Card id="h-ct" icon={<I.File size={20} />} title="Umowa" picked={draft.contracts.length > 0} any="dowolna" onClear={() => set({ contracts: [] })}>
      <div className="segm" style={{ "--n": CONTRACTS.length } as React.CSSProperties}>
        {CONTRACTS.map(([key, name]) => {
          const on = draft.contracts.includes(key);
          return (
            <button key={key} type="button" aria-pressed={on} className={on ? "on" : ""} onClick={() => set({ contracts: toggle(draft.contracts, key) })}>
              <span className="lbl">{name}</span>
              <span className="mono">{num(preview?.facets.contracts[key] ?? 0)}</span>
            </button>
          );
        })}
      </div>
      <p className="foot">Stawki B2B porównujemy netto, umowę o pracę brutto.</p>
    </Card>
  );
}

function WhereCard({ draft, preview, set }: CardProps) {
  const [more, setMore] = useState(false);
  const all = preview?.facets.cities ?? [];
  const shown = more ? all : all.filter((c, i) => i < CITIES_SHOWN || draft.cities.includes(c.name));
  const hidden = all.length - shown.length;
  const picked = !draft.remote || !draft.onsite || draft.cities.length > 0;
  return (
    <Card id="h-where" icon={<I.Pin size={20} />} title="Gdzie" picked={picked} any="wszędzie" onClear={() => set({ remote: true, onsite: true, cities: [] })}>
      <div className="checks">
        <button type="button" aria-pressed={draft.remote} className={`check${draft.remote ? " on" : ""}`} onClick={() => set({ remote: !draft.remote })}>
          <span className="box">{draft.remote && <I.Check size={12} stroke={3.4} />}</span>
          <span className="txt">
            <b>Zdalnie</b>
            <span>Cały tydzień z domu, z każdego miejsca</span>
          </span>
          <span className="mono">{num(preview?.facets.remote ?? 0)}</span>
        </button>
        <button type="button" aria-pressed={draft.onsite} className={`check${draft.onsite ? " on" : ""}`} onClick={() => set({ onsite: !draft.onsite })}>
          <span className="box">{draft.onsite && <I.Check size={12} stroke={3.4} />}</span>
          <span className="txt">
            <b>Hybrydowo lub w biurze</b>
            <span>{draft.cities.length ? draft.cities.join(", ") : "W każdym mieście"}</span>
          </span>
          <span className="mono">{num(preview?.facets.onsite ?? 0)}</span>
        </button>
      </div>
      {draft.onsite && (
        <div className="cities">
          <div className="cities-h">
            <span className="sub-label">Miasta dla hybrydy i biura</span>
            {(hidden > 0 || more) && (
              <button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore((m) => !m)}>
                {more ? "Mniej miast" : `Więcej miast (${hidden})`}
              </button>
            )}
          </div>
          <div className="chips tight">
            <button type="button" aria-pressed={!draft.cities.length} className={`chip sm${draft.cities.length ? "" : " on"}`} onClick={() => set({ cities: [] })}>
              Wszystkie
            </button>
            {shown.map((c) => {
              const on = draft.cities.includes(c.name);
              return (
                <button key={c.name} type="button" aria-pressed={on} className={`chip sm${on ? " on" : ""}${c.count ? "" : " zero"}`} onClick={() => set({ cities: toggle(draft.cities, c.name) })}>
                  <span>{c.name}</span>
                  <span className="mono">{num(c.count)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}

/** The minimum on the pay's upper bound: a stepper, a histogram to click, quick picks */
function PayCard({ draft, preview, set }: CardProps) {
  const bins = preview?.facets.pay_bins ?? [];
  const max = Math.max(1, ...bins.map((b) => b.count));
  const picked = draft.min_pay > 0 || draft.no_pay;
  return (
    <Card id="h-pay" icon={<I.Wallet size={20} />} title="Stawka" picked={picked} any="bez limitu" onClear={() => set({ min_pay: 0, no_pay: false })}>
      <div className="stepper">
        <button type="button" className="step-btn" aria-label="Mniej o tysiąc" disabled={!draft.min_pay} onClick={() => set({ min_pay: Math.max(0, draft.min_pay - 1000) })}>
          −
        </button>
        <div className="pay-now" aria-live="polite">
          <b key={draft.min_pay} className="pop">
            {draft.min_pay ? `od ${zl(draft.min_pay)}` : "Bez limitu"}
          </b>
          <span>{draft.min_pay ? `górne widełki, około ${Math.round(draft.min_pay / 168)} zł/h na B2B` : "górne widełki, miesięcznie"}</span>
        </div>
        <button type="button" className="step-btn" aria-label="Więcej o tysiąc" onClick={() => set({ min_pay: Math.min(100000, draft.min_pay + 1000) })}>
          +
        </button>
      </div>
      <div className="hist">
        <div className="bars" role="group" aria-label="Rozkład stawek: kliknij słupek, by ustawić próg">
          {bins.map((b, i) => {
            const lit = !draft.min_pay || b.from >= draft.min_pay || (i === bins.length - 1 && draft.min_pay >= b.from);
            const next = bins[i + 1]?.from;
            const range = i === 0 ? "do 10 tys." : next ? `${b.from / 1000}–${next / 1000} tys.` : `od ${b.from / 1000} tys.`;
            return (
              <button
                key={b.from}
                type="button"
                className={`bar${lit ? " lit" : ""}`}
                style={{ height: Math.max(3, Math.round((b.count / max) * 80)) }}
                aria-label={`${range}: ${b.count} ${offers(b.count)}, ustaw próg`}
                title={`${range}: ${num(b.count)} ${offers(b.count)}`}
                onClick={() => set({ min_pay: b.from })}
              />
            );
          })}
          {!bins.length && <span className="skel" style={{ width: "100%", height: 60 }} />}
        </div>
        <div className="axis" aria-hidden="true">
          <span>do 10</span>
          <span>20</span>
          <span>30</span>
          <span>40</span>
          <span>50+ tys.</span>
        </div>
      </div>
      <div className="picks">
        {PICKS.map((v) => (
          <button key={v} type="button" aria-pressed={draft.min_pay === v} className={`chip sm${draft.min_pay === v ? " on" : ""}`} onClick={() => set({ min_pay: draft.min_pay === v ? 0 : v })}>
            {v / 1000} tys.
          </button>
        ))}
      </div>
      <button type="button" aria-pressed={draft.no_pay} className={`mini${draft.no_pay ? " on" : ""}`} onClick={() => set({ no_pay: !draft.no_pay })}>
        <span className="box">{draft.no_pay && <I.Check size={11} stroke={3.4} />}</span>
        <span>Także oferty bez podanej stawki</span>
        <span className="mono">{num(preview?.facets.no_pay ?? 0)}</span>
      </button>
    </Card>
  );
}

const STEP_NAME: Record<Step, string> = {
  all: "Wszystkie",
  tech: "Technologie",
  role: "Stanowisko",
  level: "Poziom",
  where: "Gdzie",
  pay: "Stawka",
  contract: "Umowa",
};

function stepValue(step: Step, d: Draft): string {
  switch (step) {
    case "all":
      return "oferty IT";
    case "tech":
      return d.techs.length ? d.techs.join(d.techs_all ? " i " : " lub ") : "dowolne";
    case "role":
      return d.roles.map(roleLabel).join(", ") || "dowolne";
    case "level":
      return d.levels.join(", ") || "dowolny";
    case "where":
      return whereText(d.remote, d.onsite, d.cities);
    case "pay":
      return payText(d.min_pay);
    case "contract":
      return d.contracts.length === 2 ? "B2B lub UoP" : d.contracts[0] === "b2b" ? "B2B" : d.contracts[0] === "uop" ? "umowa o pracę" : "dowolna";
  }
}

/** What the search finds: the count, three facts, the button, then what each step cuts and what to loosen */
function Summary(props: { draft: Draft; preview?: Preview; error: Error | null; set: SetDraft; saving: boolean; saveError: Error | null; onShow: () => void }) {
  const { draft, preview: p, set } = props;
  if (props.error && !p) {
    return (
      <div className="summary">
        <div className="err">Nie mogę policzyć ofert: {props.error.message}</div>
      </div>
    );
  }
  if (!p) {
    return (
      <div className="summary">
        <span className="kicker">Twoje wyszukiwanie</span>
        <span className="skel" style={{ width: "55%", height: 56 }} />
        <span className="skel" style={{ width: "100%", height: 56 }} />
        <span className="skel" style={{ width: "100%", height: 240 }} />
      </div>
    );
  }
  const steps = p.funnel.slice(1);
  const scale = Math.max(1, steps[0]?.count ?? 1);
  // The step that cuts the most, of those worth loosening (level, where, pay, contract)
  let worst = -1;
  let worstCut = 0;
  p.funnel.forEach((f, i) => {
    if (i < 3) return;
    const cut = p.funnel[i - 1].count - f.count;
    if (cut > worstCut) {
      worstCut = cut;
      worst = i;
    }
  });
  const pool = p.base - p.excluded;
  return (
    <div className="summary">
      <span className="kicker">Twoje wyszukiwanie</span>
      <div className="count-block" aria-live="polite">
        <div className="count">
          <b key={p.total} className={`pop${p.total ? "" : " zero"}`}>
            {num(p.total)}
          </b>
          <span>{plural(p.total, ["oferta pasuje", "oferty pasują", "ofert pasuje"])}</span>
        </div>
        <p className="count-sub">
          z {num(pool)} ofert IT
          {p.new > 0 && (
            <>
              {" · "}
              <em>
                {p.new} {plural(p.new, ["nowa", "nowe", "nowych"])}
              </em>{" "}
              z ostatniej doby
            </>
          )}
          {p.excluded > 0 && <> · {num(p.excluded)} pomijamy przez „Nie chcę” w profilu</>}
        </p>
      </div>

      <dl className="facts">
        <div>
          <dt>{plural(p.companies, ["firma", "firmy", "firm"])}</dt>
          <dd>{num(p.companies)}</dd>
        </div>
        <div>
          <dt>zdalnie</dt>
          <dd>{p.remote_share == null ? "–" : `${Math.round(p.remote_share * 100)}%`}</dd>
        </div>
        <div>
          <dt title="Mediana górnych widełek: połowa ofert płaci więcej, połowa mniej">mediana</dt>
          <dd>{p.median_top ? `${Math.round(p.median_top / 1000)} tys.` : "–"}</dd>
        </div>
      </dl>

      <button type="button" className="cta" disabled={!p.total || props.saving} onClick={props.onShow}>
        <span>{p.total ? `Pokaż ${num(p.total)} ${plural(p.total, ["ofertę", "oferty", "ofert"])}` : "Nic nie pasuje, poluzuj warunki"}</span>
        {p.total > 0 && <I.Arrow size={18} stroke={2.4} />}
      </button>
      {props.saveError && <div className="err">Nie udało się zapisać: {props.saveError.message}</div>}

      <button
        type="button"
        role="switch"
        aria-checked={draft.notify}
        className={`switch${draft.notify ? " on" : ""}`}
        title="Mail po pobraniach o 7:00 i 15:00, gdy dojdzie pasująca oferta. Maile ruszą razem z logowaniem."
        onClick={() => set({ notify: !draft.notify })}
      >
        <span className="trk">
          <i />
        </span>
        <b>Daj znać o nowych</b>
        <span className="when">mail o 7:00 i 15:00</span>
      </button>

      <hr className="divider" />

      {p.hint && (
        <div className="hint">
          <I.Bulb size={20} />
          <span className="t">
            <b>{p.hint.label}</b>
            <span>
              Byłoby {num(p.hint.count)} {offers(p.hint.count)}, o {num(p.hint.count - p.total)} więcej
            </span>
          </span>
          <button type="button" onClick={() => p.hint && set(p.hint.patch)}>
            Zmień
          </button>
        </div>
      )}

      <div className="funnel">
        <div className="funnel-h">
          <b>Co ile odcina</b>
          <span>z {num(pool)} ofert IT</span>
        </div>
        {steps.map((f, j) => {
          const i = j + 1;
          const cut = p.funnel[i - 1].count - f.count;
          const width = f.count ? Math.max(2, Math.round((f.count / scale) * 1000) / 10) : 0;
          return (
            <div key={f.key} className={`fs${i === worst ? " hot" : ""}`}>
              <div className="fs-line">
                <span className="fs-name">{STEP_NAME[f.key]}</span>
                <span className="fs-val" title={stepValue(f.key, draft)}>
                  {stepValue(f.key, draft)}
                </span>
                <span className="fs-cut">{cut ? `−${num(cut)}` : ""}</span>
                <span className="fs-n">{num(f.count)}</span>
              </div>
              <span className="fs-track">
                <span className="fs-fill" style={{ width: `${width}%` }} />
              </span>
            </div>
          );
        })}
      </div>

    </div>
  );
}

/** The searches kept: a click loads one into the form */
function Saved({ items, draft, onLoad }: { items?: SavedSearch[]; draft: Draft; onLoad: (s: SavedSearch) => void }) {
  return (
    <section className="saved-sec" aria-labelledby="h-saved">
      <div className="card-h">
        <I.Bookmark size={20} />
        <h2 id="h-saved">Zapisane wyszukiwania</h2>
        {!!items?.length && (
          <div className="card-act">
            <span className="any">kliknij, by wczytać</span>
          </div>
        )}
      </div>
      {items && !items.length && <div className="empty-saved">Jeszcze nic. Ustaw kryteria i kliknij „Pokaż”: wyszukiwanie zapisze się tutaj, z liczbą nowych ofert po każdym pobraniu.</div>}
      {!!items?.length && (
        <div className="saved-grid">
          {items.map((s) => {
            const on = sameDraft(draftOf(s), draft);
            const line = [s.techs.length ? s.techs.join(", ") : "każda technologia", s.levels.join(", ") || "każdy poziom", whereText(s.remote, s.onsite, s.cities), payText(s.min_pay)].join(" · ");
            return (
              <button key={s.id} type="button" aria-pressed={on} className={`saved${on ? " on" : ""}`} onClick={() => onLoad(s)}>
                <span className="head">
                  <b>{s.name}</b>
                  {on && <span className="loaded">wczytane</span>}
                  {s.new > 0 && (
                    <span className="badge-new">
                      +{s.new} {plural(s.new, ["nowa", "nowe", "nowych"])}
                    </span>
                  )}
                </span>
                <span className="line">{line}</span>
                <span className="foot-line">
                  <b>
                    {num(s.count)} {offers(s.count)}
                  </b>
                  <span aria-hidden="true">·</span>
                  <span>{whenText(s.last_viewed_at)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
