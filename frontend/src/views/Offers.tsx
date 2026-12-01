import "./offers/offers.css";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useOffers, visitNow } from "@/account";
import { fmt, isNarrow, plural } from "@/ui/format";
import { Page } from "@/ui/Shell";
import { useRowInView } from "@/ui/useRowInView";
import { Title } from "@/ui/Title";

import { sentOn, startApplication } from "./applications/data";
import { day } from "./applications/model";
import { AskDialog } from "./offers/AskDialog";
import { isUnread, keepNotify, listOf, markOpened, type Marks, marksNow, notifyNow, type Offer, offerById, offersNow, saveMarks, type Sort, type Tab } from "./offers/data";
import { Foot } from "./offers/Foot";
import { List, Order, PAGE } from "./offers/List";
import { Sheet } from "./offers/Sheet";
import { Wants } from "./offers/Wants";

// The old page of the sheet leaves for this long before the new one comes; a rejected row folds away; the rejection can be
// taken back; the tag counts to a new score
const SWAP_MS = 170;
const BYE_MS = 380;
const UNDO_MS = 6200;
const COUNT_MS = 420;
// The least time between "Aplikuj" and the question (it comes when the user is back on this tab), and how long its thanks stay
const ASK_MS = 900;
const ASKED_MS = 5200;

type State = Marks & {
  tab: Tab;
  sort: Sort;
  /** One column only: the open offer has taken the list's place */
  open: boolean;
  /** "Skąd ocena" is unfolded */
  fold: boolean;
  notify: boolean;
  /** An offer was picked by hand. Until then, in one column, no row of the list is marked as open */
  touched: boolean;
  /** The picked offer, and the one on the sheet (it follows after the old page has left) */
  sel: number;
  shown: number;
  out: boolean;
  swap: number;
  /** The score on the sheet's tag, times ten */
  tag: number;
  page: number;
  from: number;
  listSeq: number;
  leaving: number;
  /** One render without transitions, when a row leaves the list for good or comes back */
  snap: boolean;
  undo: { id: number; t: string } | null;
  undoSeq: number;
  /** The dialog: asking about an offer, or (done) thanking for the answer */
  ask: { id: number; done: boolean } | null;
  markY: number;
  markH: number;
};

/** What the list holds when the view opens. A return opens on what came since the last visit */
function begin(back: boolean): State {
  const marks = marksNow();
  const tab: Tab = back && offersNow().some((o) => !marks.gone[o.id] && isUnread(o, true, marks)) ? "new" : "all";
  const first = listOf(tab, "match", back, marks)[0] as Offer | undefined;
  return {
    ...marks,
    seen: first ? { ...marks.seen, [first.id]: true } : marks.seen,
    held: first && !marks.seen[first.id] ? { [first.id]: true } : {},
    tab,
    sort: "match",
    open: false,
    fold: false,
    notify: notifyNow(),
    touched: false,
    sel: first ? first.id : -1,
    shown: first ? first.id : -1,
    out: false,
    swap: 0,
    tag: first ? Math.round(first.s * 10) : 0,
    page: PAGE,
    from: 0,
    listSeq: 0,
    leaving: -1,
    snap: false,
    undo: null,
    undoSeq: 0,
    ask: null,
    markY: 0,
    markH: 0,
  };
}

/** The title: its words name the list you look at, its pill counts it */
function titleOf(tab: Tab, back: boolean, n: number): { lead: string; pill: string } {
  if (tab === "new") return { lead: back ? "Od ostatniej wizyty" : "Od wczoraj", pill: `${fmt(n)} ${plural(n, ["nowa oferta", "nowe oferty", "nowych ofert"])}` };
  if (tab === "gone") return { lead: "Odrzucone przez Ciebie", pill: `${fmt(n)} ${plural(n, ["oferta", "oferty", "ofert"])}` };
  if (tab === "saved") return { lead: plural(n, ["Na później czeka", "Na później czekają", "Na później czeka"]), pill: `${fmt(n)} ${plural(n, ["oferta", "oferty", "ofert"])}` };
  return { lead: "Dla Ciebie mamy", pill: `${fmt(n)} ${plural(n, ["ofertę", "oferty", "ofert"])}` };
}

function OffersView({ back, days }: { back: boolean; days: number }) {
  const [st, setSt] = useState(() => begin(back));
  const set = (patch: Partial<State> | ((s: State) => Partial<State>)) => setSt((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) }));
  // What the timers read: the state as last rendered
  const now = useRef(st);
  now.current = st;

  // The row of each offer, as last drawn. An offer that left the list keeps its entry, as on the board: the highlight
  // then rests (unseen) on the row that took its place, and glides from there to the next offer picked
  const rowEls = useRef(new Map<number, HTMLButtonElement>());
  const rowsEl = useRef<HTMLOListElement>(null);
  const sinEl = useRef<HTMLDivElement>(null);
  const yesEl = useRef<HTMLButtonElement>(null);
  const t = useRef({ swap: 0, bye: 0, undo: 0, ask: 0, tagRaf: 0 });
  // One column: where the list was scrolled to when an offer took its place, and where to scroll after the next render
  const backY = useRef(0);
  const toY = useRef<number | null>(null);
  // "Aplikuj" was pressed: the offer, when, and whether the user has left this tab since
  const away = useRef<{ id: number; at: number; left: boolean } | null>(null);
  // The offer the dialog asks about; kept while the dialog fades away
  const askOf = useRef<Offer | null>(null);

  const { seen, saved, gone, sent } = st;
  useRowInView(st.sel);
  // The offers are read again when something they are scored from changes (a skill confirmed in the CV tab)
  useOffers();

  useEffect(() => {
    saveMarks({ seen, saved, gone, sent });
  }, [seen, saved, gone, sent]);
  useEffect(() => keepNotify(st.notify), [st.notify]);
  // The list was opened: what comes from now on is what the next visit calls new
  useEffect(markOpened, []);

  const order = listOf(st.tab, st.sort, back, st);
  const count = order.length;
  const idx = order.findIndex((o) => o.id === st.sel);
  const page = Math.max(st.page, idx + 1);
  const shown = offerById(st.shown);
  const shownIdx = order.findIndex((o) => o.id === st.shown);
  const title = titleOf(st.tab, back, count);
  if (st.ask) askOf.current = offerById(st.ask.id) ?? askOf.current;
  const asking = !!st.ask && !st.ask.done;
  const thanking = !!st.ask && st.ask.done;

  /** Where the highlight goes: over the open offer's row, clear of the hairlines above and below it */
  const measure = () => {
    const el = rowEls.current.get(now.current.sel);
    const on = el && el.isConnected && el.offsetParent ? el : null;
    const top = on ? on.offsetTop + 6 : null;
    const h = on ? Math.max(0, on.offsetHeight - 11) : 0;
    setSt((s) => {
      const y = top ?? s.markY;
      return y !== s.markY || h !== s.markH ? { ...s, markY: y, markH: h } : s;
    });
  };
  useLayoutEffect(() => {
    measure();
    if (toY.current != null) {
      const y = toY.current;
      toY.current = null;
      window.scrollTo(0, y);
    }
  });
  useEffect(() => {
    void document.fonts?.ready.then(measure);
    const ro = new ResizeObserver(measure);
    if (rowsEl.current) ro.observe(rowsEl.current);
    const timers = t.current;
    return () => {
      ro.disconnect();
      clearTimeout(timers.swap);
      clearTimeout(timers.bye);
      clearTimeout(timers.undo);
      clearTimeout(timers.ask);
      cancelAnimationFrame(timers.tagRaf);
    };
  }, []);

  // The render without transitions is over two frames later
  useEffect(() => {
    if (!st.snap) return;
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => set({ snap: false }));
    });
    return () => cancelAnimationFrame(raf);
  }, [st.snap]);

  // The dialog opened: its first answer takes the focus. Closed: the focus goes back where it was
  const focusBefore = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (asking) {
      focusBefore.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      yesEl.current?.focus({ preventScroll: true });
    } else if (focusBefore.current) {
      const el = focusBefore.current;
      focusBefore.current = null;
      if (el.isConnected) el.focus({ preventScroll: true });
    }
  }, [asking]);

  // After "Aplikuj" the advert opens in its own tab. The question comes when the user is back on this one
  useEffect(() => {
    const leave = () => {
      if (away.current) away.current.left = true;
    };
    const comeBack = () => {
      const a = away.current;
      if (!a || !a.left) return;
      away.current = null;
      clearTimeout(t.current.ask);
      t.current.ask = window.setTimeout(
        () => {
          clearTimeout(t.current.undo);
          set({ ask: { id: a.id, done: false }, undo: null });
        },
        Math.max(0, ASK_MS - (performance.now() - a.at)),
      );
    };
    const seenChange = () => (document.visibilityState === "hidden" ? leave() : comeBack());
    document.addEventListener("visibilitychange", seenChange);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", comeBack);
    return () => {
      document.removeEventListener("visibilitychange", seenChange);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", comeBack);
    };
  }, []);

  /** Count Up: the tag on the sheet runs to the new score */
  const countTo = (to: number) => {
    cancelAnimationFrame(t.current.tagRaf);
    const from = now.current.tag;
    const t0 = performance.now();
    const step = (at: number) => {
      const p = Math.min(1, (at - t0) / COUNT_MS);
      const v = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      setSt((s) => (s.tag === v ? s : { ...s, tag: v }));
      if (p < 1) t.current.tagRaf = requestAnimationFrame(step);
    };
    t.current.tagRaf = requestAnimationFrame(step);
  };

  /** Another offer on the sheet: the old page leaves, then the new one comes */
  const show = (id: number, patch?: Partial<State>) => {
    clearTimeout(t.current.swap);
    set((s) => ({ sel: id, out: true, ...(s.seen[id] ? null : { seen: { ...s.seen, [id]: true }, held: { ...s.held, [id]: true } }), ...patch }));
    t.current.swap = window.setTimeout(() => {
      set((s) => ({ shown: id, out: false, swap: s.swap + 1 }));
      if (sinEl.current) sinEl.current.scrollTop = 0;
      const o = offerById(id);
      if (o) countTo(Math.round(o.s * 10));
    }, SWAP_MS);
  };

  const pick = (id: number) => {
    const narrow = isNarrow();
    if (narrow && !st.open) {
      backY.current = window.scrollY;
      toY.current = 0;
    }
    if (id === st.sel) {
      set(narrow && !st.open ? { open: true, touched: true } : { touched: true });
      return;
    }
    show(id, narrow ? { open: true, touched: true } : { touched: true });
  };

  /** An offer picked on the sheet, among its company's others: it may not be in the tab shown, and then the list goes to all the offers */
  const pickOther = (id: number) => {
    if (st.gone[id]) return;
    if (!order.some((o) => o.id === id)) setList({ tab: "all" });
    pick(id);
  };

  const step = (d: number) => () => {
    const o = order[idx + d];
    if (!o) return;
    set({ page: Math.max(page, idx + d + 1) });
    pick(o.id);
  };

  /** Another tab or order: the list starts again from its first page, and its rows spring in anew */
  const setList = (patch: Partial<State>) => set((s) => ({ page: PAGE, from: 0, listSeq: s.listSeq + 1, ...(patch.tab && patch.tab !== s.tab ? { held: {} } : null), ...patch }));

  // Rejecting: the row folds away, the next offer opens, and for a few seconds the foot lets you take it back.
  // In the tab of the rejected ones the same button brings one back: its row folds away from there
  const reject = () => {
    const id = st.sel;
    const o = offerById(id);
    if (!o || idx < 0 || st.leaving >= 0) return;
    const nxt = order[idx + 1] || order[idx - 1];
    set({ leaving: id });
    clearTimeout(t.current.bye);
    if (st.tab === "gone") {
      t.current.bye = window.setTimeout(() => {
        set((s) => {
          const left = { ...s.gone };
          delete left[id];
          return { gone: left, leaving: -1, snap: true, open: false };
        });
        if (nxt) show(nxt.id);
        if (isNarrow()) toY.current = backY.current;
      }, BYE_MS);
      return;
    }
    clearTimeout(t.current.undo);
    t.current.bye = window.setTimeout(() => {
      set((s) => ({ gone: { ...s.gone, [id]: true }, leaving: -1, snap: true, undo: { id, t: o.t }, undoSeq: s.undoSeq + 1, open: false }));
      if (nxt) show(nxt.id);
      if (isNarrow()) toY.current = backY.current;
    }, BYE_MS);
    t.current.undo = window.setTimeout(() => set({ undo: null }), BYE_MS + UNDO_MS);
  };

  const undo = () => {
    const u = st.undo;
    if (!u) return;
    clearTimeout(t.current.undo);
    set((s) => {
      const left = { ...s.gone };
      delete left[u.id];
      return { gone: left, undo: null, snap: true };
    });
    show(u.id);
  };

  const save = () =>
    set((s) => {
      const m = { ...s.saved };
      if (m[s.sel]) delete m[s.sel];
      else m[s.sel] = true;
      return { saved: m };
    });

  const apply = () => {
    if (st.sent[st.sel]) return;
    clearTimeout(t.current.ask);
    away.current = { id: st.sel, at: performance.now(), left: false };
  };

  const askYes = () => {
    const a = now.current.ask;
    if (!a) return;
    clearTimeout(t.current.ask);
    // The CV went out: the offer is marked here and gets its sheet in Aplikacje
    const o = offerById(a.id);
    if (o) startApplication(o);
    set((s) => ({ sent: { ...s.sent, [a.id]: true }, ask: { id: a.id, done: true } }));
    t.current.ask = window.setTimeout(() => set({ ask: null }), ASKED_MS);
  };
  const askNo = () => {
    clearTimeout(t.current.ask);
    set({ ask: null });
  };

  const rootCls =
    "v-offers" +
    (st.open ? " is-open" : "") +
    (st.snap ? " snap" : "") +
    (st.ask ? (st.ask.done ? " has-thanks" : " has-ask") : st.undo ? " has-undo" : "") +
    (st.markH ? "" : " nomark") +
    (st.touched ? "" : " fresh");

  return (
    <Page mode="app" className={rootCls}>
      <main>
        <div className="w-wrap">
          <section className="a-hero o-top" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 56, textAlign: "center" }}>
            <Title lead={title.lead} pill={title.pill} />
            <div className="o-tools2">
              <Order
                sort={st.sort}
                onSort={(sort) => {
                  if (st.sort !== sort) setList({ sort });
                }}
              />
              <Wants />
            </div>
            <p className="w-fade a-lede" style={{ margin: "20px 0 0", maxWidth: 520, fontSize: 16, lineHeight: 1.55, color: "#B5B0A6", animationDelay: "160ms" }}>
              <span style={{ display: "block", textWrap: "balance" }}>{back ? `Ostatnia wizyta ${days === 1 ? "wczoraj" : `${days} dni temu`}. Najpierw to, co doszło od tego czasu.` : "Ułożone od najlepiej dopasowanej do Twojego CV."}</span>
              <span style={{ display: "block", textWrap: "balance" }}>{back ? "Przejrzane oferty są przygaszone, zapisane czekają w zakładce." : "Od teraz rpjob otwiera się od razu na tej liście."}</span>
            </p>
          </section>

          <div className="a-work w-fade" style={{ marginTop: 44, animationDelay: "220ms" }}>
            <Sheet offer={shown} pos={shownIdx + 1} count={count} tag={st.tag} out={st.out} swap={st.swap} fold={st.fold} onFold={() => set((s) => ({ fold: !s.fold }))} boxRef={sinEl} onPick={pickOther} rejected={st.gone} />
            <List
              order={order}
              page={page}
              tab={st.tab}
              sort={st.sort}
              back={back}
              marks={st}
              sel={st.sel}
              leaving={st.leaving}
              listSeq={st.listSeq}
              from={st.from}
              markY={st.markY}
              markH={st.markH}
              notify={st.notify}
              onTab={(tab) => {
                if (st.tab !== tab) setList({ tab });
              }}
              onSort={(sort) => {
                if (st.sort !== sort) setList({ sort });
              }}
              onPick={pick}
              onMore={() => set({ page: page + PAGE, from: page })}
              onNotify={() => set((s) => ({ notify: !s.notify }))}
              rowsRef={rowsEl}
              rowRef={(id, el) => {
                if (el) rowEls.current.set(id, el);
              }}
            />
          </div>
        </div>

        <Foot
          posTxt={(idx >= 0 ? `Oferta ${idx + 1} z ${count}` : "Oferta") + (st.sent[st.sel] ? ` · CV wysłane ${day(sentOn(st.sel) ?? 0)}` : "")}
          title={shown ? shown.t : ""}
          href={shown ? shown.u : "#"}
          noPrev={idx <= 0}
          noNext={idx < 0 || idx >= count - 1}
          saved={!!st.saved[st.sel]}
          restore={st.tab === "gone"}
          sent={!!st.sent[st.sel]}
          undoTitle={st.undo ? st.undo.t : null}
          undoSeq={st.undoSeq}
          thanksFor={thanking && askOf.current ? askOf.current.c : null}
          onBack={() => {
            toY.current = backY.current;
            set({ open: false });
          }}
          onPrev={step(-1)}
          onNext={step(1)}
          onReject={reject}
          onUndo={undo}
          onSave={save}
          onApply={apply}
        />
      </main>

      <AskDialog open={asking} offer={askOf.current} onYes={askYes} onNo={askNo} yesRef={yesEl} />
    </Page>
  );
}

/** The app's home: the ranked offers, the open one as a document beside them, and what to do with it */
export default function Offers() {
  // A return (the list was last opened on an earlier day) opens on what came since
  const [{ back, days }] = useState(visitNow);
  return <OffersView back={back} days={days} />;
}
