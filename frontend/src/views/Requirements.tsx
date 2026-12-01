import "./requirements/requirements.css";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { fmt, isNarrow, plural, prefersCalm } from "@/ui/format";
import { Page, StepsBar } from "@/ui/Shell";
import { Pill, Title } from "@/ui/Title";

import { ASK, describe, keepStore, lastNow, loadStore, saveSearch, type Search, searchName } from "./requirements/data";
import { EDITORS, type Ui } from "./requirements/Editors";
import { AppFoot, StartFoot } from "./requirements/Foot";
import { Sheet, type Row } from "./requirements/Sheet";

type Mode = "start" | "app";

/**
 * What you are looking for, in eight points: the sheet "SZUKAM" and the editor of the point you are on.
 * "start" is step 03 of the first run (the points are walked through, then the search starts);
 * "app" is the tab "Wymagania" (nothing to walk through; what counts is what differs from the saved search).
 */
export default function Requirements({ mode }: { mode: Mode }) {
  // The two modes are two routes of one component: a key keeps one's state out of the other
  return <View key={mode} mode={mode} />;
}

function View({ mode }: { mode: Mode }) {
  const app = mode === "app";
  const [kept] = useState(loadStore);
  const [s, setS] = useState<Search>(kept.draft);
  const [savedSearch, setSavedSearch] = useState<Search>(kept.saved);
  const [sel, setSel] = useState(app ? 0 : kept.sel);
  const [done, setDone] = useState<Record<number, true>>(app ? {} : kept.done);
  // The tab on one column: a point's editor is open in the sheet's place
  const [open, setOpen] = useState(false);
  const [back, setBack] = useState(false);
  const [jump, setJump] = useState(0);
  const [ui, setUiState] = useState<Ui>({ q: "", qx: "", moreCities: false });
  const col = useRef<HTMLDivElement>(null);
  const backY = useRef(0);
  const toY = useRef<number | null>(null);

  const set = (patch: Partial<Search>) => setS((now) => ({ ...now, ...patch }));
  const setUi = (patch: Partial<Ui>) => setUiState((now) => ({ ...now, ...patch }));

  // The search (and how far the walk got) outlives the view: a trip to the search and back loses nothing
  useEffect(() => {
    keepStore(app ? { draft: s } : { draft: s, sel, done });
  }, [app, s, sel, done]);

  // Moving to another line leaves the one you were on marked as looked at.
  // In the tab, on one column, a line opens its editor in the sheet's place (also the line that is already the chosen one)
  const go = (j: number) => {
    if (j === sel && !(app && !open)) return;
    setDone((d) => ({ ...d, [sel]: true }));
    setBack(j < sel);
    setJump((n) => n + 1);
    if (app && !open && isNarrow()) backY.current = window.scrollY;
    setSel(j);
    setOpen(true);
  };
  const close = () => {
    toY.current = backY.current || 0;
    setOpen(false);
  };

  // The search page is its own chunk: if you come back before it has loaded, this view was never taken down,
  // so it has to look again at what "Zapisz i szukaj ponownie" saved a moment ago
  useEffect(() => {
    const again = () => setSavedSearch(loadStore().saved);
    window.addEventListener("popstate", again);
    return () => window.removeEventListener("popstate", again);
  }, []);

  // Back on the list of the tab (one column): where it was scrolled to before a line was opened
  useLayoutEffect(() => {
    if (toY.current == null) return;
    const y = toY.current;
    toY.current = null;
    window.scrollTo(0, y);
  }, [open]);

  // After a move to another point the editor's head is brought back into view, if it was scrolled away
  useEffect(() => {
    const el = col.current;
    if (!jump || !el) return;
    const top = el.getBoundingClientRect().top;
    if (top < 8 || top > window.innerHeight - 160) window.scrollTo({ top: window.scrollY + top - 16, behavior: prefersCalm() ? "auto" : "smooth" });
  }, [jump]);

  const { lines } = describe(s);
  const saved = useMemo(() => describe(savedSearch).lines, [savedSearch]);
  // The tab: which lines differ from the saved search. Its title counts them; with none it says what the search gives
  const chg = lines.map((l, j) => app && l.value !== saved[j].value);
  const nChg = chg.filter(Boolean).length;
  const dirty = nChg > 0;
  const chgNames = lines.filter((_, j) => chg[j]).map((l) => l.label).join(", ");
  // What changed stays readable while it fades out after an undo
  const [lastChg, setLastChg] = useState<{ names: string; n: number } | null>(null);
  if (dirty && (lastChg?.names !== chgNames || lastChg.n !== nChg)) setLastChg({ names: chgNames, n: nChg });
  const shown = dirty ? { names: chgNames, n: nChg } : lastChg;

  const rows: Row[] = lines.map((l, j) => ({
    ...l,
    state: sel === j ? "now" : app ? "set" : done[j] ? "done" : "todo",
    changed: chg[j],
    was: saved[j].value,
  }));
  // The way on: the next line still waiting, looking down from here first; none left means the search
  let left = 0;
  let next = -1;
  for (let i = 1; i <= rows.length; i++) {
    const j = (sel + i) % rows.length;
    if (rows[j].state === "todo") {
      left++;
      if (next < 0) next = j;
    }
  }
  const ready = left === 0;

  const name = searchName(s);
  const Editor = EDITORS[sel];
  const last = lastNow();

  const note = app ? (
    <p className="w-mono q-st q-note" aria-live="polite" style={{ margin: "16px 0 0", paddingLeft: 40, fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
      <span className="a">{`Ostatnie szukanie: ${last.when}. Z ${fmt(last.of)} ogłoszeń ${plural(last.left, ["została", "zostały", "zostało"])} ${fmt(last.left)} ${plural(last.left, ["oferta", "oferty", "ofert"])}.`}</span>
      <span className="b" style={{ color: "#93A5FF" }}>
        {shown ? `${plural(shown.n, ["Zmieniony", "Zmienione", "Zmienionych"])} ${shown.n} ${plural(shown.n, ["punkt", "punkty", "punktów"])}. Wynik pokaże nowe szukanie.` : ""}
      </span>
    </p>
  ) : (
    <p className="w-mono" aria-live="polite" style={{ margin: "16px 0 0", paddingLeft: 40, fontSize: 12, lineHeight: 1.5, color: ready ? "#7CCFA4" : "#8C877D" }}>
      {ready ? "Wszystkie punkty przejrzane. Możesz szukać." : `Ofert poszukamy po wszystkich punktach. ${plural(left, ["Został", "Zostały", "Zostało"])} ${left}.`}
    </p>
  );

  return (
    <Page mode={mode} fit className={`rq${app && open ? " is-open" : ""}${dirty ? " dirty" : ""}`}>
      <main>
        <div className="w-wrap">
          {app ? null : <StepsBar at={3} />}

          <section className="a-hero" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: app ? 56 : 44, textAlign: "center" }}>
            {app ? (
              <Title
                lead={dirty ? "Do zapisania" : "Te wymagania dają"}
                pill={dirty ? `${nChg} ${plural(nChg, ["zmiana", "zmiany", "zmian"])}` : `${fmt(last.left)} ${plural(last.left, ["ofertę", "oferty", "ofert"])}`}
              />
            ) : (
              // The pill asks about the point you are on; its question rolls over as you move on
              <h1 className="a-h1">
                <span className="w-bl">Powiedz,</span>
                <span className="w-bl" style={{ animationDelay: "60ms" }}>
                  <Pill text={ASK[sel]} />
                </span>
                <span className="w-bl" style={{ animationDelay: "120ms" }}>
                  chcesz pracować
                </span>
              </h1>
            )}
            {app ? (
              <p className="w-fade a-lede q-st" style={{ margin: "20px 0 0", maxWidth: 560, fontSize: 16, lineHeight: 1.55, color: "#B5B0A6", animationDelay: "160ms" }}>
                <span className="a">
                  <span style={{ display: "block", textWrap: "balance" }}>Według tych ośmiu punktów dobieramy Twoje oferty.</span>
                  <span style={{ display: "block", textWrap: "balance" }}>Zmień dowolny z nich, a poszukamy jeszcze raz.</span>
                </span>
                <span className="b">
                  <span style={{ display: "block", textWrap: "balance" }}>Ile ofert zostanie, pokaże dopiero nowe szukanie.</span>
                  <span style={{ display: "block", textWrap: "balance" }}>Oferty zapisane i odrzucone zostają bez zmian.</span>
                </span>
              </p>
            ) : (
              <p className="w-fade" style={{ margin: "20px 0 0", maxWidth: 560, fontSize: 16, lineHeight: 1.55, color: "#B5B0A6", textWrap: "balance", animationDelay: "160ms" }}>
                Zaczęliśmy od tego, co wyszło z Twojego CV. Przejdź przez osiem punktów i popraw, co trzeba. Ofert poszukamy dopiero na końcu.
              </p>
            )}
          </section>

          <div className="a-work w-fade" style={{ marginTop: 44, animationDelay: "220ms" }}>
            <Sheet app={app} name={name} rows={rows} onPick={go} note={note} />

            <div className="q-col" ref={col} style={{ display: "flex", flexDirection: "column", minWidth: 0, minHeight: 520 }}>
              <ol className="q-prog" aria-hidden="true">
                {rows.map((r) => (
                  <li key={r.label} className={r.state + (r.changed ? " chg" : "")} />
                ))}
              </ol>
              <Editor key={sel} s={s} set={set} ui={ui} setUi={setUi} app={app} dir={back ? "back" : ""} />
            </div>
          </div>
        </div>

        {app ? (
          <AppFoot
            lastTxt={`Nowe oferty sprawdzimy ${last.next}`}
            chgTxt={shown ? plural(shown.n, ["Zmieniony punkt", "Zmienione punkty", "Zmienione punkty"]) : ""}
            chgNames={shown ? shown.names : ""}
            onClose={close}
            onReset={() => setS(savedSearch)}
            onSave={() => saveSearch(s)}
          />
        ) : (
          <StartFoot sel={sel} next={next} onGo={go} onSearch={() => saveSearch(s)} />
        )}
      </main>
    </Page>
  );
}
