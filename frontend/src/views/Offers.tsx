import "./offers/offers.css";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router";

import { useOffers, visitNow } from "@/account";
import { fmt, isNarrow, plural } from "@/ui/format";
import { AFTER_SIGN_IN, offerPath, Page } from "@/ui/Shell";
import { useRowInView } from "@/ui/useRowInView";
import { Title } from "@/ui/Title";

import { sentOn, startApplication } from "./applications/data";
import { day } from "./applications/model";
import { AskDialog } from "./offers/AskDialog";
import { Bar } from "./offers/Bar";
import { isFresh, keepNotify, markOpened, type Marks, marksNow, notifyNow, type Offer, offerById, offersNow, saveMarks, type Sort } from "./offers/data";
import { Foot } from "./offers/Foot";
import { both, type Narrow, narrowed, NONE, parse, passes } from "./offers/narrow";
import { Filters } from "./offers/Filters";
import { Only } from "./offers/Only";
import { Order } from "./offers/Order";
import { Queue, type QueueFoot } from "./offers/Queue";
import { appOf, goneOf, type Layout, layOut, SEC_SHORT, type SecId, SECS } from "./offers/sections";
import { Sheet } from "./offers/Sheet";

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
  sort: Sort;
  /** The words in the field that narrows the list */
  typed: string;
  /** What the filters' panel picks, beside those words */
  pick: Narrow;
  /** The one section shown; "": the whole list */
  only: SecId | "";
  /** The offers new at the start of the visit: they keep their section until "oznacz jako przejrzane" */
  fresh: Record<number, true>;
  /** Where each offer was put when the list was last laid out */
  lay: Layout;
  folded: Partial<Record<SecId, boolean>>;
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

/** The sections as they are drawn: each with the offers it holds now (the rejected ones live, the rest as laid out) */
function sectionsOf(s: Pick<State, "lay" | "gone" | "sort"> & { only?: SecId | "" }, f: ReturnType<typeof parse>["f"], m: Marks) {
  return SECS.filter((id) => !s.only || id === s.only).map((id) => ({ id, ids: id === "gone" ? goneOf(m, f, s.sort) : s.lay[id].filter((x) => !s.gone[x]) }));
}
/** The offers in the order prev / next and the keys go through: the open sections, top to bottom */
function orderOf(secs: { id: SecId; ids: number[] }[], folded: State["folded"]): Offer[] {
  return secs
    .filter((s) => !folded[s.id])
    .flatMap((s) => s.ids)
    .map((id) => offerById(id))
    .filter((o): o is Offer => !!o);
}

/** What the list holds when the view opens: what came since the last visit on top, the first of it open */
function begin(back: boolean, asked: number): State {
  const marks = marksNow();
  const fresh: Record<number, true> = {};
  for (const o of offersNow()) if (isFresh(o, back) && !marks.seen[o.id] && !marks.gone[o.id]) fresh[o.id] = true;
  const lay = layOut(fresh, marks, NONE, "match");
  const folded = { gone: true };
  const top = orderOf(sectionsOf({ lay, gone: marks.gone, sort: "match" }, NONE, marks), folded)[0] as Offer | undefined;
  // The address may name an offer (/offers/:id): it opens instead of the first one, if the list has it and it was not rejected
  // An offer asked for before signing in was kept by the guard (main.tsx): it opens now
  let want = asked;
  try {
    const kept = window.sessionStorage.getItem(AFTER_SIGN_IN);
    window.sessionStorage.removeItem(AFTER_SIGN_IN);
    if (want < 0 && kept && /^\/offers\/\d+$/.test(kept)) want = Number(kept.slice(8));
  } catch {
    /* no storage: the list opens on its first offer */
  }
  const named = want >= 0 && !marks.gone[want] ? offerById(want) : undefined;
  const first = named ?? top;
  return {
    ...marks,
    seen: first ? { ...marks.seen, [first.id]: true } : marks.seen,
    sort: "match",
    typed: "",
    pick: NONE,
    only: "",
    fresh,
    lay,
    folded,
    // In one column an offer the address names is shown itself, not the list it is in
    open: !!named && isNarrow(),
    fold: false,
    notify: notifyNow(),
    touched: !!named,
    sel: first ? first.id : -1,
    shown: first ? first.id : -1,
    out: false,
    swap: 0,
    tag: first ? Math.round(first.s * 10) : 0,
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

const idsOf = (lay: Layout) => [lay.new, lay.saved, lay.sent, lay.exp, lay.rest].map((x) => x.join(",")).join("|");

function OffersView({ back }: { back: boolean }) {
  // The offer the address names (/offers/:id), if any
  const asked = Number(useParams().id ?? -1);
  const [st, setSt] = useState(() => begin(back, Number.isInteger(asked) ? asked : -1));
  // The open offer is in the address, so the page can be bookmarked or its link sent on (the owner, 2026-12-03). It replaces
  // the entry instead of adding one: going back leaves the offers, it does not walk through every offer looked at
  useEffect(() => {
    if (st.sel < 0 || window.location.pathname === offerPath(st.sel)) return;
    // Safari refuses more than 100 of these in 30 s and throws; the address then just waits for the next offer
    try {
      window.history.replaceState(window.history.state, "", offerPath(st.sel));
    } catch {
      /* the address stays as it was */
    }
  }, [st.sel]);
  const set = (patch: Partial<State> | ((s: State) => Partial<State>)) => setSt((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) }));
  // What the timers and the keys read: the state as last rendered
  const now = useRef(st);
  now.current = st;

  const rowEls = useRef(new Map<number, HTMLButtonElement>());
  const scrollEl = useRef<HTMLDivElement>(null);
  const sinEl = useRef<HTMLDivElement>(null);
  const fieldEl = useRef<HTMLInputElement>(null);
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

  const { f: typedF, toks } = useMemo(() => parse(st.typed), [st.typed]);
  const f = useMemo(() => both(typedF, st.pick), [typedF, st.pick]);
  const secs = sectionsOf(st, f, st);
  // Every section with its count, for the menu that picks one: also those not shown now
  const counts = sectionsOf({ ...st, only: "" }, f, st).map((x) => ({ id: x.id, n: x.ids.length }));
  const only = <Only only={st.only} secs={counts} onOnly={(id) => relay(id ? { only: id, folded: { ...now.current.folded, [id]: false } } : { only: "" })} />;
  const order = orderOf(secs, st.folded);
  const idx = order.findIndex((o) => o.id === st.sel);
  const shown = offerById(st.shown);
  const all = offersNow().filter((o) => !st.gone[o.id]);
  const count = all.filter((o) => passes(o, f)).length;
  const here = secs.find((s) => s.ids.includes(st.sel));
  if (st.ask) askOf.current = offerById(st.ask.id) ?? askOf.current;
  const asking = !!st.ask && !st.ask.done;
  const thanking = !!st.ask && st.ask.done;

  /** Where the highlight goes: over the open offer's row, clear of the hairlines above and below it; none in a folded section */
  const measure = () => {
    const el = rowEls.current.get(now.current.sel);
    const on = el && el.isConnected && el.offsetParent && !el.closest(".of-sb.fold") ? el : null;
    const top = on ? on.offsetTop + 5 : null;
    const h = on ? Math.max(0, on.offsetHeight - 9) : 0;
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
    if (scrollEl.current) ro.observe(scrollEl.current);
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
    set((s) => ({ sel: id, out: true, ...(s.seen[id] ? null : { seen: { ...s.seen, [id]: true } }), ...patch }));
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

  const step = (d: number) => () => {
    const s = now.current;
    const list = orderOf(sectionsOf(s, both(parse(s.typed).f, s.pick), s), s.folded);
    const at = list.findIndex((o) => o.id === s.sel);
    const o = list[at < 0 ? (d > 0 ? 0 : list.length - 1) : at + d];
    if (o) pick(o.id);
  };

  /**
   * The list laid out again, for new words, another order or "oznacz jako przejrzane". Its rows spring in again only when what
   * it holds changed; if the open offer is no longer in it, the first one opens.
   */
  const relay = (patch: Partial<State>) => {
    const s = { ...now.current, ...patch };
    const nf = both(parse(s.typed).f, s.pick);
    const lay = layOut(s.fresh, s, nf, s.sort);
    const moved = idsOf(lay) !== idsOf(now.current.lay);
    const next = { ...patch, lay, ...(moved ? { listSeq: now.current.listSeq + 1 } : null) };
    const list = orderOf(sectionsOf({ ...s, lay }, nf, s), s.folded);
    if (list.length && !list.some((o) => o.id === s.sel)) show(list[0].id, next);
    else set(next);
    if (moved && scrollEl.current) scrollEl.current.scrollTop = 0;
  };

  const foldSec = (id: SecId) => set((s) => ({ folded: { ...s.folded, [id]: !s.folded[id] } }));

  const readAll = () => {
    const s = now.current;
    const seenNow = { ...s.seen };
    for (const id of Object.keys(s.fresh)) seenNow[+id] = true;
    relay({ fresh: {}, seen: seenNow });
  };

  // Rejecting: the row folds away, the next offer opens, and for a few seconds the list's foot lets you take it back.
  // A rejected offer opened from its section comes back with the same button
  const reject = () => {
    const s = now.current;
    const id = s.sel;
    const o = offerById(id);
    if (!o || s.leaving >= 0) return;
    const list = orderOf(sectionsOf(s, both(parse(s.typed).f, s.pick), s), s.folded);
    const at = list.findIndex((x) => x.id === id);
    const nxt = list[at + 1] || list[at - 1];
    set({ leaving: id });
    clearTimeout(t.current.bye);
    if (s.gone[id]) {
      t.current.bye = window.setTimeout(() => {
        const left = { ...now.current.gone };
        delete left[id];
        set({ leaving: -1, snap: true });
        relay({ gone: left, open: false });
        if (isNarrow()) toY.current = backY.current;
      }, BYE_MS);
      return;
    }
    clearTimeout(t.current.undo);
    t.current.bye = window.setTimeout(() => {
      set((x) => ({ gone: { ...x.gone, [id]: true }, leaving: -1, snap: true, undo: { id, t: o.t }, undoSeq: x.undoSeq + 1, open: false }));
      if (nxt && nxt.id !== id) show(nxt.id);
      if (isNarrow()) toY.current = backY.current;
    }, BYE_MS);
    t.current.undo = window.setTimeout(() => set({ undo: null }), BYE_MS + UNDO_MS);
  };

  const undo = () => {
    const u = now.current.undo;
    if (!u) return;
    clearTimeout(t.current.undo);
    set((s) => {
      const left = { ...s.gone };
      delete left[u.id];
      return { gone: left, undo: null, snap: true };
    });
    show(u.id);
  };

  /** With one section shown, an offer that has just left it (saved, unsaved, applied to) gives the sheet to its neighbour */
  const leaves = (s: State, id: number, lay: Layout) => {
    if (!s.only || s.only === "gone" || id !== s.sel || lay[s.only].includes(id)) return;
    const list = orderOf(sectionsOf(s, both(parse(s.typed).f, s.pick), s), s.folded);
    const at = list.findIndex((x) => x.id === id);
    const nxt = list[at + 1] || list[at - 1];
    if (nxt && nxt.id !== id) show(nxt.id);
  };

  const save = () => {
    const s = now.current;
    // A search that left nothing has no offer to save
    if (!offerById(s.sel)) return;
    const m = { ...s.saved };
    if (m[s.sel]) delete m[s.sel];
    else m[s.sel] = true;
    // The row goes to "Zapisane" (or back) at once
    const lay = layOut(s.fresh, { ...s, saved: m }, both(parse(s.typed).f, s.pick), s.sort);
    set({ saved: m, lay });
    leaves(s, s.sel, lay);
  };

  const apply = () => {
    if (now.current.sent[now.current.sel] || !offerById(now.current.sel)) return;
    clearTimeout(t.current.ask);
    away.current = { id: now.current.sel, at: performance.now(), left: false };
  };

  const askYes = () => {
    const a = now.current.ask;
    if (!a) return;
    clearTimeout(t.current.ask);
    // The CV went out: the offer is marked here and gets its sheet in Aplikacje
    const o = offerById(a.id);
    if (o) startApplication(o);
    const s = now.current;
    const sent = { ...s.sent, [a.id]: true as const };
    const lay = layOut(s.fresh, { ...s, sent }, both(parse(s.typed).f, s.pick), s.sort);
    set({ sent, ask: { id: a.id, done: true }, lay });
    leaves(s, a.id, lay);
    t.current.ask = window.setTimeout(() => set({ ask: null }), ASKED_MS);
  };
  const askNo = () => {
    clearTimeout(t.current.ask);
    set({ ask: null });
  };

  // The keys of the queue, on a desktop: ↑ ↓ (or J K) go through it, S saves, X rejects, Z takes a rejection back, / narrows.
  // Not while typing, nor while the dialog asks
  const keys = useRef({ step, save, reject, undo });
  keys.current = { step, save, reject, undo };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || isNarrow()) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (now.current.ask && !now.current.ask.done) return;
      if (document.querySelector(".o-want.open, .o-sort.open")) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const run: Record<string, () => void> = {
        ArrowDown: keys.current.step(1),
        j: keys.current.step(1),
        ArrowUp: keys.current.step(-1),
        k: keys.current.step(-1),
        s: keys.current.save,
        x: keys.current.reject,
        z: keys.current.undo,
        "/": () => fieldEl.current?.focus(),
      };
      if (!run[k]) return;
      e.preventDefault();
      run[k]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pos = here && idx >= 0 ? `${SEC_SHORT[here.id]} · ${here.ids.indexOf(st.sel) + 1} z ${here.ids.length}` : "";
  const foot: QueueFoot = st.undo
    ? { kind: "undo", title: st.undo.t, seq: st.undoSeq }
    : thanking && askOf.current
      ? { kind: "thanks", company: askOf.current.c }
      : { kind: "progress", seen: order.filter((o) => st.seen[o.id]).length, n: order.length };

  const rootCls =
    "v-offers f-queue" +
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
            <Title lead="Dla Ciebie mamy" pill={`${fmt(count)} ${plural(count, ["ofertę", "oferty", "ofert"])}`} />
            <div className="o-tools2 o-tools-hero">
              {only}
              <Order sort={st.sort} onSort={(sort) => st.sort !== sort && relay({ sort })} />
              <Filters pick={st.pick} typed={typedF} offers={all} onPick={(pick) => relay({ pick })} />
            </div>
          </section>

          <div className="a-work w-fade" style={{ marginTop: 44, animationDelay: "160ms" }}>
            <Queue
              tools={
                <>
                  {only}
              <Order sort={st.sort} onSort={(sort) => st.sort !== sort && relay({ sort })} />
                  <Filters pick={st.pick} typed={typedF} offers={all} onPick={(pick) => relay({ pick })} />
                </>
              }
              typed={st.typed}
              onTyped={(typed) => relay({ typed })}
              fieldRef={fieldEl}
              toks={toks}
              total={all.length}
              narrowedNow={narrowed(f)}
              only={st.only}
              secs={secs}
              fold={st.folded}
              onFold={foldSec}
              onReadAll={readAll}
              back={back}
              fresh={st.fresh}
              marks={st}
              sel={st.sel}
              leaving={st.leaving}
              listSeq={st.listSeq}
              markY={st.markY}
              markH={st.markH}
              notify={st.notify}
              onNotify={() => set((s) => ({ notify: !s.notify }))}
              onPick={pick}
              onUndo={undo}
              foot={foot}
              scrollRef={scrollEl}
              rowRef={(id, el) => {
                if (el) rowEls.current.set(id, el);
                else rowEls.current.delete(id);
              }}
            />
            <Sheet
              offer={shown}
              app={shown && st.sent[shown.id] ? appOf(shown.id) : undefined}
              tag={st.tag}
              out={st.out}
              swap={st.swap}
              fold={st.fold}
              onFold={() => set((s) => ({ fold: !s.fold }))}
              boxRef={sinEl}
              onPick={pick}
              rejected={st.gone}
              bar={
                shown ? (
                  <Bar
                    pos={pos}
                    noPrev={idx <= 0}
                    noNext={idx < 0 || idx >= order.length - 1}
                    onPrev={step(-1)}
                    onNext={step(1)}
                    restore={!!st.gone[st.sel]}
                    saved={!!st.saved[st.sel]}
                    sent={!!st.sent[st.sel]}
                    href={shown.u}
                    onReject={reject}
                    onSave={save}
                    onApply={apply}
                  />
                ) : null
              }
            />
          </div>
        </div>

        <Foot
          posTxt={(pos || "Oferta") + (st.sent[st.sel] ? ` · CV wysłane ${day(sentOn(st.sel) ?? 0)}` : "")}
          title={shown ? shown.t : ""}
          href={shown ? shown.u : "#"}
          noPrev={idx <= 0}
          noNext={idx < 0 || idx >= order.length - 1}
          saved={!!st.saved[st.sel]}
          restore={!!st.gone[st.sel]}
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

/** The app's home: the ranked offers as a queue in sections, the open one as a document beside them */
export default function Offers() {
  // A return (the list was last opened on an earlier day) calls the new ones "since the last visit"
  const [{ back }] = useState(visitNow);
  return <OffersView back={back} />;
}
