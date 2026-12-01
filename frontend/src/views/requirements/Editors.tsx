import { cap, fmt } from "@/ui/format";

import { CITIES_SHOWN, cityList, CV_ADD, EX_ADD, fromCv, LANG_LEVELS, LANG_NAME, LANGS, levelNote, LEVELS, lookup, PICKS, ROLES, roleLabel, techsNow, type Picked, type Search } from "./data";
import { CHIPS, Cross, Desc, GROUP, HINT, Minus, Opt, PaneHead, Plus } from "./parts";

/** What is typed or unfolded in the editors; it stays as you move between the points */
export type Ui = { q: string; qx: string; moreCities: boolean };

export type EditorProps = {
  s: Search;
  set: (patch: Partial<Search>) => void;
  ui: Ui;
  setUi: (patch: Partial<Ui>) => void;
  /** The tab of the app: the descriptions no longer say what came from the CV */
  app: boolean;
  /** "back" when you came from a point further down: the editor then slides in from the left */
  dir: string;
};

function toggled(m: Picked, name: string): Picked {
  const next = { ...m };
  if (next[name]) delete next[name];
  else next[name] = true;
  return next;
}

const BODY: React.CSSProperties = { borderTop: "1px solid #2B2924", paddingTop: 18, display: "flex", flexDirection: "column", gap: 22 };
const LIST: React.CSSProperties = { borderBottom: "1px solid #22201C" };
const EMPTY: React.CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 36, fontSize: 14, color: "#8C877D" };
const MORE: React.CSSProperties = { minHeight: 36, padding: "0 6px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer" };

function Technologies({ s, set, ui, setUi, app, dir }: EditorProps) {
  const add = (t: string) => () => {
    // A technology you look for cannot stay on the list of the ones you do not want
    set({ techs: s.techs.concat([t]), excl: s.excl.filter((x) => x !== t) });
    setUi({ q: "" });
  };
  const cvAdd = fromCv().skills.filter((k) => s.techs.indexOf(k[0]) < 0).slice(0, CV_ADD);
  const sugs = lookup(ui.q, s.techs);
  const typed = !!ui.q.trim();
  return (
    <section className={`q-pane ${dir}`} aria-labelledby="q-h0">
      <PaneHead at={0} name="Technologie" />
      <Desc>
        {app
          ? "W czym chcesz pracować. Dodaj kolejne technologie albo usuń te, w których nie chcesz już szukać."
          : "W czym chcesz pracować. Technologie zaznaczone w analizie już tu są; dodaj kolejne albo usuń te, w których nie chcesz szukać."}
      </Desc>
      <div style={BODY}>
        <div style={GROUP}>
          <span style={HINT}>Szukasz w</span>
          <div style={{ ...CHIPS, alignItems: "center" }}>
            {s.techs.map((t, i) => (
              <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                {i > 0 ? <span className="q-join">{s.all ? "i" : "lub"}</span> : null}
                <button type="button" className="q-chip on w-f" aria-label={`Usuń ${t}`} onClick={() => set({ techs: s.techs.filter((x) => x !== t) })}>
                  <span>{t}</span>
                  <Cross />
                </button>
              </span>
            ))}
            {!s.techs.length ? <span style={EMPTY}>Każda technologia. Wybierz coś niżej, żeby zawęzić.</span> : null}
          </div>
          {s.techs.length > 1 ? (
            <div className="q-mode" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px", paddingTop: 4 }}>
              <span id="q-mode" style={HINT}>
                Oferta ma mieć
              </span>
              <div className="q-seg" role="group" aria-labelledby="q-mode">
                <button type="button" className="w-f" aria-pressed={!s.all} onClick={() => set({ all: false })}>
                  dowolną z nich
                </button>
                <button type="button" className="w-f" aria-pressed={s.all} onClick={() => set({ all: true })}>
                  wszystkie naraz
                </button>
              </div>
            </div>
          ) : null}
        </div>
        {cvAdd.length > 0 ? (
          <div style={GROUP}>
            <span style={HINT}>Dodaj z Twojego CV</span>
            <div style={CHIPS}>
              {cvAdd.map(([n, years]) => (
                <button key={n} type="button" className="q-chip w-f" aria-label={`Dodaj ${n}`} onClick={add(n)}>
                  <Plus />
                  <span>{n}</span>
                  {years ? <span className="k w-mono">{years}</span> : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div style={GROUP}>
          <label htmlFor="q-tech" style={HINT}>
            Albo inna technologia
          </label>
          <input id="q-tech" className="q-in" type="text" autoComplete="off" placeholder="np. Go, Angular, Kubernetes" value={ui.q} onChange={(e) => setUi({ q: e.target.value })} />
          {typed ? (
            <div style={CHIPS}>
              {sugs.map((t) => (
                <button key={t} type="button" className="q-chip w-f" onClick={add(t)}>
                  <Plus />
                  <span>{t}</span>
                </button>
              ))}
              {!sugs.length ? <span style={{ fontSize: 14, color: "#8C877D" }}>Nie mamy takiej w słowniku.</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Role({ s, set, app, dir }: EditorProps) {
  const any = ROLES.some((r) => s.roles[r]);
  return (
    <section className={`q-pane ${dir}`} aria-labelledby="q-h1">
      <PaneHead at={1} name="Stanowisko" clear={any ? "Każde" : undefined} onClear={() => set({ roles: {} })} />
      <Desc>{"Rodzaj pracy, nie tytuł z ogłoszenia. " + (app ? "" : "Role z Twojego CV są już zaznaczone. ") + "Nic nie zaznaczone znaczy: każde stanowisko."}</Desc>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", columnGap: 32, borderBottom: "1px solid #22201C" }}>
        {ROLES.map((r) => (
          <Opt key={r} name={roleLabel(r)} on={!!s.roles[r]} onClick={() => set({ roles: toggled(s.roles, r) })} />
        ))}
      </div>
    </section>
  );
}

function Level({ s, set, dir }: EditorProps) {
  const any = LEVELS.some((l) => s.levels[l]);
  return (
    <section className={`q-pane ${dir}`} aria-labelledby="q-h2">
      <PaneHead at={2} name="Poziom" clear={any ? "Każdy" : undefined} onClear={() => set({ levels: {} })} />
      <Desc>{`${levelNote()} Możesz zaznaczyć więcej niż jeden. Junior obejmuje też staże.`}</Desc>
      <div style={LIST}>
        {LEVELS.map((l) => (
          <Opt key={l} name={l} on={!!s.levels[l]} onClick={() => set({ levels: toggled(s.levels, l) })} />
        ))}
      </div>
    </section>
  );
}

const MODES: ["remote" | "hybrid" | "office", string, string][] = [
  ["remote", "Zdalnie", "Cały tydzień z domu, z każdego miejsca"],
  ["hybrid", "Hybrydowo", "Część tygodnia w biurze, reszta z domu"],
  ["office", "W biurze", "Cały tydzień na miejscu"],
];

function Where({ s, set, ui, setUi, app, dir }: EditorProps) {
  const cities = cityList(s);
  const picked = cities.filter((c) => s.cities[c]);
  // A picked city stays in sight even when the rest is folded away
  const shown = cities.filter((c, i) => ui.moreCities || i < CITIES_SHOWN || s.cities[c]);
  return (
    <section className={`q-pane ${dir}`} aria-labelledby="q-h3">
      <PaneHead at={3} name="Gdzie" />
      <Desc>{(app || !fromCv().city ? "" : "Miasto wzięliśmy z nagłówka CV. ") + "Oferty zdalne nie mają miasta, więc miasta dotyczą tylko pracy hybrydowej i w biurze."}</Desc>
      <div style={LIST}>
        {MODES.map(([key, name, sub]) => (
          <Opt key={key} name={name} sub={sub} on={s[key]} onClick={() => set({ [key]: !s[key] })} />
        ))}
      </div>
      {s.hybrid || s.office ? (
        <div style={{ ...GROUP, paddingTop: 20 }}>
          <span style={HINT}>Miasta dla pracy hybrydowej i w biurze</span>
          <div style={CHIPS}>
            <button type="button" className={`q-chip w-f${picked.length ? "" : " on"}`} aria-pressed={!picked.length} onClick={() => set({ cities: {} })}>
              <span>Wszystkie</span>
            </button>
            {shown.map((c) => (
              <button key={c} type="button" className={`q-chip w-f${s.cities[c] ? " on" : ""}`} aria-pressed={!!s.cities[c]} onClick={() => set({ cities: toggled(s.cities, c) })}>
                <span>{c}</span>
              </button>
            ))}
            <button type="button" className="a-lnk w-f" aria-expanded={ui.moreCities} onClick={() => setUi({ moreCities: !ui.moreCities })} style={MORE}>
              {ui.moreCities ? "Mniej miast" : `Więcej miast (${cities.length - shown.length})`}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Pay({ s, set, app, dir }: EditorProps) {
  return (
    <section className={`q-pane ${dir}`} aria-labelledby="q-h4">
      <PaneHead at={4} name="Stawka" clear={s.minPay > 0 ? "Bez limitu" : undefined} onClear={() => set({ minPay: 0, noPay: false })} />
      <Desc>{"Najmniej, ile ma sięgać górna granica widełek, miesięcznie." + (app ? "" : " W CV stawki nie ma, więc zaczynamy bez limitu.")}</Desc>
      <div style={{ ...BODY, paddingTop: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <button type="button" className="q-step w-f" aria-label="Mniej o tysiąc" onClick={() => set({ minPay: Math.max(0, s.minPay - 1000) })}>
            <Minus />
          </button>
          <div aria-live="polite" style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: "1 1 auto", gap: 2, textAlign: "center" }}>
            <span style={{ fontSize: 26, lineHeight: 1.15, fontWeight: 700, letterSpacing: "-0.02em", color: "#EFECE5" }}>{s.minPay ? `od ${fmt(s.minPay)} zł` : "Bez limitu"}</span>
            <span className="w-mono" style={{ fontSize: 12, color: "#8C877D" }}>
              {s.minPay ? `około ${Math.round(s.minPay / 168)} zł za godzinę na B2B` : "pokażemy każdą stawkę"}
            </span>
          </div>
          <button type="button" className="q-step w-f" aria-label="Więcej o tysiąc" onClick={() => set({ minPay: Math.min(50000, s.minPay + 1000) })}>
            <Plus size={16} width={2.2} />
          </button>
        </div>
        <div style={GROUP}>
          <span style={HINT}>Albo od razu</span>
          <div style={{ ...CHIPS, alignItems: "center" }}>
            {PICKS.map((v) => (
              <button key={v} type="button" className={`q-chip w-f${s.minPay === v ? " on" : ""}`} aria-pressed={s.minPay === v} onClick={() => set({ minPay: s.minPay === v ? 0 : v })}>
                <span>{`od ${v / 1000} tys.`}</span>
              </button>
            ))}
          </div>
        </div>
        {s.minPay > 0 ? (
          <Opt className="q-mode" name="Pokaż też oferty bez podanej stawki" sub="Część ogłoszeń widełek nie podaje" on={s.noPay} onClick={() => set({ noPay: !s.noPay })} style={{ borderBottom: "1px solid #22201C" }} />
        ) : null}
      </div>
    </section>
  );
}

const CONTRACTS = [
  ["b2b", "B2B", "Faktura, stawka netto"],
  ["uop", "Umowa o pracę", "Etat, stawka brutto"],
];

function Contract({ s, set, dir }: EditorProps) {
  return (
    <section className={`q-pane ${dir}`} aria-labelledby="q-h5">
      <PaneHead at={5} name="Umowa" />
      <Desc>Nic nie zaznaczone znaczy: każda umowa. Gdy oferta daje obie, stawkę liczymy z tej lepszej.</Desc>
      <div style={LIST}>
        {CONTRACTS.map(([key, name, sub]) => (
          <Opt key={key} name={name} sub={sub} on={!!s.contracts[key]} onClick={() => set({ contracts: toggled(s.contracts, key) })} />
        ))}
      </div>
    </section>
  );
}

function Language({ s, set, dir }: EditorProps) {
  const put = (l: string, v: number) => () => {
    const m = { ...s.langs };
    if (v) m[l] = v;
    else delete m[l];
    set({ langs: m });
  };
  const known = LANGS.filter((l) => s.langs[l]);
  const rest = LANGS.filter((l) => !s.langs[l]);
  const cvLangs = fromCv().langs;
  return (
    <section className={`q-pane ${dir}`} aria-labelledby="q-h6">
      <PaneHead at={6} name="Język" />
      <Desc>Języki, które znasz, i jak dobrze. Oferta, która wymaga innego języka albo wyższego poziomu, nie trafi do wyników.</Desc>
      <div style={LIST}>
        {known.map((l) => (
          <div key={l} className="q-lang">
            <span style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
              <span className="nm">{cap(LANG_NAME[l])}</span>
              {cvLangs[l] === s.langs[l] ? (
                <span className="w-mono" style={{ fontSize: 11.5, color: "#8C877D", whiteSpace: "nowrap" }}>
                  z CV
                </span>
              ) : null}
            </span>
            <div className="q-seg q-lv" role="group" aria-label={`Poziom, język ${LANG_NAME[l]}`}>
              {LANG_LEVELS.map(([v, n]) => (
                <button key={v} type="button" className="w-f" aria-pressed={s.langs[l] === v} onClick={put(l, v)}>
                  {n}
                </button>
              ))}
            </div>
            <button type="button" className="q-x w-f" aria-label={`Usuń język ${LANG_NAME[l]}`} onClick={put(l, 0)}>
              <Cross size={15} width={2.2} />
            </button>
          </div>
        ))}
        {!known.length ? <p style={{ margin: 0, padding: "16px 0", borderTop: "1px solid #22201C", fontSize: 14, lineHeight: 1.5, color: "#8C877D" }}>Żaden język. Zostaną tylko oferty, które języka nie wymagają.</p> : null}
      </div>
      {rest.length > 0 ? (
        <div style={{ ...GROUP, paddingTop: 20 }}>
          <span style={HINT}>Dodaj język</span>
          <div style={CHIPS}>
            {rest.map((l) => (
              // A language comes back at the level the CV gave it, any other starts at B2
              <button key={l} type="button" className="q-chip w-f" aria-label={`Dodaj język ${LANG_NAME[l]}`} onClick={put(l, cvLangs[l] || 4)}>
                <Plus />
                <span>{cap(LANG_NAME[l])}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Exclude({ s, set, ui, setUi, dir }: EditorProps) {
  const add = (t: string) => () => {
    set({ excl: s.excl.concat([t]) });
    setUi({ qx: "" });
  };
  // Dictionary names that are neither in the CV nor in the search
  const cv = fromCv();
  const mine = cv.skills.map((k) => k[0]).concat(cv.near);
  const offer = techsNow()
    .filter((t) => mine.indexOf(t) < 0 && s.techs.indexOf(t) < 0 && s.excl.indexOf(t) < 0)
    .slice(0, EX_ADD);
  const sugs = lookup(ui.qx, s.excl.concat(s.techs));
  const typed = !!ui.qx.trim();
  return (
    <section className={`q-pane ${dir}`} aria-labelledby="q-h7">
      <PaneHead at={7} name="Nie chcę pracować z" clear={s.excl.length > 0 ? "Wyczyść" : undefined} onClear={() => set({ excl: [] })} />
      <Desc>Oferta, która wymaga czegoś z tej listy, nie trafi do wyników. Możesz zostawić pustą.</Desc>
      <div style={BODY}>
        <div style={GROUP}>
          <span style={HINT}>Wykluczasz</span>
          <div style={{ ...CHIPS, alignItems: "center" }}>
            {s.excl.map((t) => (
              <button key={t} type="button" className="q-chip no on w-f" aria-label={`Przestań wykluczać ${t}`} onClick={() => set({ excl: s.excl.filter((x) => x !== t) })}>
                <span>{t}</span>
                <Cross />
              </button>
            ))}
            {!s.excl.length ? <span style={EMPTY}>Nic. Każda technologia może się pojawić.</span> : null}
          </div>
        </div>
        <div style={GROUP}>
          <span style={HINT}>Popularne technologie, których nie ma w Twoim CV</span>
          <div style={CHIPS}>
            {offer.map((t) => (
              <button key={t} type="button" className="q-chip no w-f" aria-label={`Wyklucz ${t}`} onClick={add(t)}>
                <span>{t}</span>
              </button>
            ))}
          </div>
        </div>
        <div style={GROUP}>
          <label htmlFor="q-ex" style={HINT}>
            Albo inna technologia
          </label>
          <input id="q-ex" className="q-in" type="text" autoComplete="off" placeholder="np. PHP, Salesforce, Ruby" value={ui.qx} onChange={(e) => setUi({ qx: e.target.value })} />
          {typed ? (
            <div style={CHIPS}>
              {sugs.map((t) => (
                <button key={t} type="button" className="q-chip no w-f" onClick={add(t)}>
                  <span>{t}</span>
                </button>
              ))}
              {!sugs.length ? <span style={{ fontSize: 14, color: "#8C877D" }}>Nie mamy takiej w słowniku.</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** The editors in the order of the sheet's lines */
export const EDITORS = [Technologies, Role, Level, Where, Pay, Contract, Language, Exclude];
