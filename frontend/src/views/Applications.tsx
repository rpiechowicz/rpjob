import "./applications/applications.css";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { isNarrow } from "@/ui/format";
import { Page } from "@/ui/Shell";
import { useRowInView } from "@/ui/useRowInView";
import { Title } from "@/ui/Title";

import { type Application, type Closed, copyApp, loadApplications, saveApplications, today } from "./applications/data";
import { Foot } from "./applications/Foot";
import { List } from "./applications/List";
import { OUT, order, type Tab, titleOf, type Undo } from "./applications/model";
import { Sheet } from "./applications/Sheet";

/** The old page of the sheet leaves for this long before the new one comes */
const SWAP_MS = 170;
/** How long a change of stage can be taken back (the fuse in the foot burns for as long) */
const UNDO_MS = 6200;

/**
 * Applications: every CV that was sent has a sheet here. Left the sheet of one application, right the list
 * (running ones grouped by what needs a move, or the closed ones), and a foot with the likeliest next stage.
 * On a narrow screen the list is the screen and a tapped row opens its sheet in its place.
 */
export default function Applications() {
  const [apps, setApps] = useState<Application[]>(loadApplications);
  // Every change (a stage, a note, a date, an undo) is the account's at once
  const kept = useRef(apps);
  useEffect(() => {
    if (kept.current === apps) return;
    kept.current = apps;
    saveApplications(apps);
  }, [apps]);
  const [tab, setTab] = useState<Tab>("open");
  // sel: the row that is marked. shown: the application on the sheet; it follows sel once the old page has left
  const [sel, setSel] = useState(() => order(apps, "open")[0]?.id ?? "");
  const [shown, setShown] = useState(sel);
  const [out, setOut] = useState(false);
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);
  // Counters whose parity picks between twin keyframes, so the same animation runs again
  const [seq, setSeq] = useState({ swap: 0, list: 0, undo: 0, go: 0, up: 0 });
  const [mark, setMark] = useState({ y: 0, h: 0 });

  const rowEls = useRef(new Map<string, HTMLButtonElement>());
  const rowsEl = useRef<HTMLOListElement>(null);
  const sinEl = useRef<HTMLDivElement>(null);
  const swapT = useRef(0);
  const undoT = useRef(0);
  // Where the page was scrolled when a sheet opened over the list, and a scroll position to apply after the next paint
  const backY = useRef(0);
  const toY = useRef<number | null>(null);
  const selRef = useRef(sel);
  selRef.current = sel;

  const list = order(apps, tab);
  const idx = list.findIndex((a) => a.id === sel);
  const cur = apps.find((a) => a.id === shown) ?? null;
  const title = titleOf(apps, tab);
  const none = !apps.length;

  /** Where the highlight goes: over the open application's row, clear of the hairlines above and below it */
  const measure = () => {
    const el = rowEls.current.get(selRef.current);
    const on = !!el && el.isConnected && !!el.offsetParent;
    setMark((m) => {
      const y = on ? el.offsetTop + 6 : m.y;
      const h = on ? Math.max(0, el.offsetHeight - 11) : 0;
      return y === m.y && h === m.h ? m : { y, h };
    });
  };

  // After every render, as the row may have moved; then the scroll position a sheet opening or closing asked for
  useLayoutEffect(() => {
    measure();
    if (toY.current != null) {
      const y = toY.current;
      toY.current = null;
      window.scrollTo(0, y);
    }
  });

  useRowInView(sel);

  useEffect(() => {
    void document.fonts?.ready.then(measure);
    const ro = new ResizeObserver(measure);
    if (rowsEl.current) ro.observe(rowsEl.current);
    return () => {
      ro.disconnect();
      clearTimeout(swapT.current);
      clearTimeout(undoT.current);
    };
    // measure reads refs only, so the one of the first render serves for good
  }, []);

  /** Another application on the sheet: the old page leaves, then the new one comes */
  const show = (id: string) => {
    clearTimeout(swapT.current);
    setSel(id);
    setOut(true);
    setTouched(true);
    swapT.current = window.setTimeout(() => {
      setShown(id);
      setOut(false);
      setSeq((s) => ({ ...s, swap: s.swap + 1, go: s.go + 1 }));
      if (sinEl.current) sinEl.current.scrollTop = 0;
    }, SWAP_MS);
  };

  const pick = (id: string) => {
    const narrow = isNarrow();
    if (narrow && !open) {
      backY.current = window.scrollY;
      toY.current = 0;
    }
    if (narrow) setOpen(true);
    if (id === sel) setTouched(true);
    else show(id);
  };

  /** A change to one application (a stage reached, an end, a note). With `what` it is a change of stage, which can be taken back for a few seconds */
  const change = (id: string, fn: (a: Application) => void, what?: string) => {
    const before = apps.find((a) => a.id === id);
    if (!before) return;
    const after = copyApp(before);
    fn(after);
    setApps(apps.map((a) => (a.id === id ? after : a)));
    if (!what) return;
    clearTimeout(undoT.current);
    setUndo({ id, was: before, what, company: before.offer.c });
    setSeq((s) => ({ ...s, undo: s.undo + 1, go: s.go + 1, up: s.up + 1, list: s.list + 1 }));
    undoT.current = window.setTimeout(() => setUndo(null), UNDO_MS);
  };

  const closeIt = (how: Closed) => {
    if (!cur) return;
    change(cur.id, (x) => {
      x.closed = how;
      x.dc = today();
      x.ev.unshift([today(), OUT[how][1], ""]);
    }, "Zamknięta:");
  };

  /** The way on: the stage most likely to come next; a closed application can be opened again */
  const go = () => {
    if (!cur) return;
    if (cur.closed) {
      change(cur.id, (x) => {
        x.closed = "";
        x.ev.unshift([today(), "Otwarta ponownie", ""]);
      }, "Otwarta ponownie:");
    } else if (cur.reach === 0) {
      change(cur.id, (x) => {
        x.reach = 1;
        x.d[1] = today();
        x.next = "Rozmowa z rekruterem";
        x.term = "";
        x.short = "";
        x.ev.unshift([today(), "Zaproszenie na rozmowę", ""]);
      }, "Etap Rozmowa:");
    } else if (cur.reach === 1) {
      change(cur.id, (x) => {
        x.reach = 2;
        x.d[2] = today();
        x.when = "";
        x.short = "do ustalenia";
        x.ev.unshift([today(), "Oferta od firmy", ""]);
      }, "Etap Oferta:");
    } else {
      change(cur.id, (x) => {
        x.closed = "accepted";
        x.dc = today();
        x.ev.unshift([today(), "Oferta przyjęta", "Gratulacje"]);
      }, "Przyjęta:");
    }
  };

  const takeBack = () => {
    if (!undo) return;
    clearTimeout(undoT.current);
    // The step is taken back; a note written since is not part of it and stays
    setApps(apps.map((x) => (x.id === undo.id ? { ...undo.was, note: x.note } : x)));
    setUndo(null);
    setSeq((s) => ({ ...s, go: s.go + 1, up: s.up + 1, list: s.list + 1 }));
  };

  /** The other tab: its first application is on the sheet at once, with no page leaving first */
  const pickTab = (t: Tab) => {
    if (t === tab) return;
    const first = order(apps, t)[0]?.id ?? "";
    clearTimeout(swapT.current);
    setTab(t);
    setSel(first);
    setShown(first);
    setOut(false);
    setSeq((s) => ({ ...s, list: s.list + 1, swap: s.swap + 1 }));
  };

  const step = (by: -1 | 1) => {
    const to = list[idx + by];
    if (to) show(to.id);
  };

  const rootCls = [open ? "is-open" : "", undo ? "has-undo" : "", mark.h ? "" : "nomark", touched ? "" : "fresh", none ? "is-empty" : ""].filter(Boolean).join(" ");
  const lede = none
    ? ["Tu zapiszemy każde CV, które wyślesz.", "Zaczyna się od przycisku „Aplikuj” przy ofercie."]
    : tab === "closed"
      ? ["Odmowy, rezygnacje i przyjęte oferty.", "Każdą z nich możesz otworzyć ponownie."]
      : ["Każde wysłane CV ma tu swoją kartkę: etap, historię i notatkę.", "Na górze to, co czeka na Twój ruch."];

  return (
    <Page mode="app" className={rootCls}>
      <main>
        <div className="w-wrap">
          <section className="a-hero o-top" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 56, textAlign: "center" }}>
            <Title lead={title.lead} pill={title.pill} />
            <p className="w-fade a-lede" style={{ margin: "20px 0 0", maxWidth: 520, fontSize: 16, lineHeight: 1.55, color: "#B5B0A6", animationDelay: "140ms" }}>
              <span style={{ display: "block", textWrap: "balance" }}>{lede[0]}</span>
              <span style={{ display: "block", textWrap: "balance" }}>{lede[1]}</span>
            </p>
          </section>

          <div className="a-work w-fade" style={{ marginTop: 44, animationDelay: "200ms" }}>
            <Sheet
              app={cur}
              at={cur ? list.findIndex((x) => x.id === cur.id) : -1}
              count={list.length}
              none={none}
              out={out}
              swap={seq.swap}
              upSeq={seq.up}
              sinRef={sinEl}
              onTerm={(v) => cur && change(cur.id, (x) => { x.term = v; x.short = v.split(",")[0]; })}
              onNote={(v) => cur && change(cur.id, (x) => { x.note = v; })}
              onClose={closeIt}
            />
            <List
              apps={apps}
              list={list}
              tab={tab}
              sel={sel}
              listSeq={seq.list}
              mark={mark}
              rowsRef={rowsEl}
              rowRef={(id, el) => {
                if (el) rowEls.current.set(id, el);
                else rowEls.current.delete(id);
              }}
              onPick={pick}
              onTab={pickTab}
            />
          </div>
        </div>

        {cur ? (
          <Foot
            app={cur}
            idx={idx}
            count={list.length}
            undo={undo}
            undoSeq={seq.undo}
            goSeq={seq.go}
            onBack={() => {
              toY.current = backY.current;
              setOpen(false);
            }}
            onStep={step}
            onGo={go}
            onUndo={takeBack}
          />
        ) : null}
      </main>
    </Page>
  );
}
