import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { plural } from "@/ui/format";

import { appliedWord, endsSoon, expiry, fetchLine, isFresh, listOf, type Marks, type Offer, picked, score, type Sort, type Tab, tok, type Token } from "./data";

/** How many rows a page of the list adds */
export const PAGE = 8;

const TABS: [Tab, string][] = [
  ["all", "Wszystkie"],
  ["new", "Nowe"],
  ["saved", "Zapisane"],
];
const SORTS: [Sort, string][] = [
  ["match", "dopasowanie"],
  ["pay", "stawka"],
  ["new", "najnowsze"],
];
/** The bands of scores the list is grouped by, when it shows everything in the order of the match */
const BANDS: [string, number, number][] = [
  ["Ocena 8 i więcej", 8, 11],
  ["Ocena od 7", 7, 8],
  ["Pozostałe", 0, 7],
];

function bandColor(s: number): string {
  return s >= 8 ? "#93A5FF" : s >= 7 ? "#C9D1FF" : "#B5B0A6";
}

/** A row's technologies: the ones you searched for, then others you have, then the first one the CV lacks; four at most */
function chipsOf(o: Offer): { list: Token[]; more: number } {
  const had = o.mu.filter((x) => x[1]).map((x) => x[0]);
  const miss = o.mu.filter((x) => !x[1]).map((x) => x[0]);
  const asked = picked();
  const out = had.filter((n) => asked.includes(n)).map((n) => tok(n, true));
  had
    .filter((n) => !asked.includes(n))
    .slice(0, Math.max(0, 4 - out.length - (miss.length ? 1 : 0)))
    .forEach((n) => out.push(tok(n, true)));
  if (miss.length) out.push({ n: `brak ${miss[0]}`, cls: "tk m" });
  return { list: out, more: o.mu.length - out.length };
}

type Props = {
  /** The whole list of the tab, in its order, and how many of its rows are shown */
  order: Offer[];
  page: number;
  tab: Tab;
  sort: Sort;
  back: boolean;
  marks: Marks;
  /** The open offer */
  sel: number;
  /** The rejected offer whose row is folding away (-1: none) */
  leaving: number;
  /** Counts the times the list was replaced: its parity picks the keyframes, so the rows spring in again */
  listSeq: number;
  /** The first row of the page just added: the stagger starts there */
  from: number;
  /** The highlight: where it sits and how tall it is */
  markY: number;
  markH: number;
  notify: boolean;
  onTab: (t: Tab) => void;
  onSort: (s: Sort) => void;
  onPick: (id: number) => void;
  onMore: () => void;
  onNotify: () => void;
  rowsRef: React.Ref<HTMLOListElement>;
  rowRef: (id: number, el: HTMLButtonElement | null) => void;
};

/** The ranked list: what was searched for, which offers to show and in what order, then the rows */
export function List(p: Props) {
  const { order, marks, back } = p;
  const count = order.length;
  const visible = order.slice(0, p.page);
  const grouped = p.tab === "all" && p.sort === "match";
  const idx = order.findIndex((o) => o.id === p.sel);
  const left = count - visible.length;

  // The rows, with a heading where a band of scores begins. Keyed by place, as on the board: a row that keeps its place
  // when the list changes is the same element, and springs in again because the keyframes' name alternates.
  const items: React.ReactNode[] = [];
  let lastBand = -1;
  visible.forEach((o, i) => {
    if (grouped) {
      const b = o.s >= 8 ? 0 : o.s >= 7 ? 1 : 2;
      if (b !== lastBand) {
        lastBand = b;
        items.push(
          <li key={`h${items.length}`} className={`o-grp${items.length ? "" : " first"}`}>
            <span className="w-mono" style={{ fontSize: 11, lineHeight: 1.5, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8C877D" }}>
              {BANDS[b][0]}
            </span>
            <span aria-hidden="true" style={{ flex: "1 1 auto", height: 1, background: "#2B2924" }} />
            <span className="w-mono" style={{ fontSize: 11.5, color: "#B5B0A6" }}>
              {order.filter((x) => x.s >= BANDS[b][1] && x.s < BANDS[b][2]).length}
            </span>
          </li>,
        );
      }
    }
    const c = chipsOf(o);
    const on = o.id === p.sel;
    const soon = endsSoon(o);
    const sent = !!marks.sent[o.id];
    // Where the person stands with the offer, said under its score: applied (and how far that went), looked at, or new
    // (the owner, 2026-12-01: "pokaż mi na liście stany: nowa, obejrzana, wysłano CV… pod oceną")
    const state = sent ? "sent" : marks.seen[o.id] || on ? "seen" : isFresh(o, back) ? "new" : "";
    const stateWord = state === "sent" ? appliedWord(o.id) || "aplikowano" : state === "seen" ? "widziana" : state === "new" ? "nowa" : "";
    const pay = o.pay[0];
    items.push(
      <li key={`r${items.length}`} className={`o-li${p.leaving === o.id ? " bye" : ""}`}>
        <div>
          <button
            type="button"
            className={`o-row w-f${on ? " now" : marks.seen[o.id] ? " seen" : ""}${state ? ` is-${state}` : ""}`}
            aria-pressed={on}
            aria-label={`Ocena ${score(o.s)}. ${o.t}, ${o.c}${stateWord ? `. ${stateWord === "aplikowano" ? "Aplikowano" : stateWord === "widziana" ? "Już widziana" : stateWord === "nowa" ? "Nowa" : `Aplikacja: ${stateWord}`}` : ""}`}
            onClick={() => p.onPick(o.id)}
            ref={(el) => p.rowRef(o.id, el)}
            style={{ animationName: p.listSeq % 2 ? "oInB" : "oInA", animationDelay: `${Math.max(0, i - p.from) * 28}ms` }}
          >
            <span className="lc" aria-hidden="true">
              <span className="sc" style={{ "--c": bandColor(o.s) } as React.CSSProperties}>
                {score(o.s)}
                {state === "sent" ? (
                  <i className="ok">
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </i>
                ) : null}
              </span>
              {stateWord ? (
                <span key={state} className="st">
                  <i />
                  {stateWord}
                </span>
              ) : null}
            </span>
            <span style={{ display: "block", minWidth: 0 }}>
              <span className="tt">{o.t}</span>
              <span className="me">
                <b>{o.c}</b> · {o.mode === "zdalnie" ? "zdalnie" : o.mode + (o.place ? `, ${o.place}` : "")}
              </span>
              <span className="ch">
                {c.list.map((k, j) => (
                  <span key={j} className={k.cls}>
                    {k.n}
                  </span>
                ))}
                {c.more > 0 ? <span className="mo w-mono">{`+${c.more}`}</span> : null}
              </span>
            </span>
            <span className="pr">
              <span className={`am${!pay && o.est ? " est" : ""}`}>{pay ? pay[3] : o.est ? o.est[3] : ""}</span>
              <span className="un w-mono">{pay ? pay[4] : o.est ? o.est[4] : ""}</span>
              {/* One mark at most; each has its own key, so a mark that replaces another pops in like a new one */}
              {soon && !sent ? (
                <span key="exp" className="o-pill exp">{expiry(o.left)}</span>
              ) : marks.saved[o.id] ? (
                <span key="sav" className="o-pill sav">
                  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                    <path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z" />
                  </svg>
                  zapisana
                </span>
              ) : null}
            </span>
          </button>
        </div>
      </li>,
    );
  });

  const emptyTxt =
    p.tab === "saved"
      ? "Nic tu jeszcze nie ma. Zapisz ofertę, żeby do niej wrócić."
      : p.tab === "new"
        ? back
          ? "Od ostatniej wizyty nie doszła żadna pasująca oferta."
          : "Od wczoraj nie doszła żadna pasująca oferta."
        : "Żadna oferta nie została. Zmień wymagania, żeby poszukać szerzej.";

  return (
    <section className="o-list" aria-label="Lista ofert" style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
      {/* The list's head is one line: which offers, and in what order. What is searched for is behind the button beside the
          title (Wants.tsx). */}
      <div className="list-head o-head">
        <div className="o-bar">
          <Tabs tab={p.tab} onTab={p.onTab} counts={TABS.map(([id]) => listOf(id, p.sort, back, marks).length)} />
          <Order sort={p.sort} onSort={p.onSort} />
        </div>
      </div>

      <ol className="o-rows" ref={p.rowsRef}>
        <li aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          <span className="o-mark" style={{ transform: `translateY(${p.markY}px)`, height: p.markH, opacity: p.markH && idx >= 0 ? 1 : 0 }} />
        </li>
        {items}
      </ol>

      {!count ? (
        <p className="w-fade" style={{ margin: 0, padding: "28px 0", borderTop: "1px solid #22201C", fontSize: 14.5, lineHeight: 1.55, color: "#B5B0A6" }}>
          {emptyTxt}
        </p>
      ) : null}
      {left > 0 ? <MoreOnScroll key={p.page} left={left} onMore={p.onMore} /> : null}

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "4px 20px", marginTop: 16, paddingTop: 10, borderTop: "1px solid #2B2924" }}>
        <span className="w-mono" style={{ fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
          {fetchLine()}
        </span>
        <button type="button" role="switch" className="a-swb w-f" aria-checked={p.notify} onClick={p.onNotify} style={{ display: "inline-flex", alignItems: "center", gap: 12, minHeight: 44, padding: "0 2px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>
          <span>Mail, gdy dojdzie pasująca oferta</span>
          <span className="a-sw" aria-hidden="true">
            <i />
          </span>
        </button>
      </div>
    </section>
  );
}

/** Which offers to show. One underline glides from the tab you were on to the one you pick (the owner: "zmień animację przełączania") */
function Tabs({ tab, onTab, counts }: { tab: Tab; onTab: (t: Tab) => void; counts: number[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<{ x: number; w: number; on: boolean }>({ x: 0, w: 0, on: false });
  const at = TABS.findIndex(([id]) => id === tab);
  const measure = () => {
    const el = box.current?.querySelectorAll("button")[at];
    if (!el) return;
    setLine((l) => (l.x === el.offsetLeft && l.w === el.offsetWidth ? l : { x: el.offsetLeft, w: el.offsetWidth, on: l.w > 0 }));
  };
  // After every render: a count that changes its width moves the line too
  useLayoutEffect(measure);
  useEffect(() => {
    void document.fonts?.ready.then(measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="o-tabs" role="group" aria-label="Które oferty pokazać" ref={box}>
      {TABS.map(([id, name], i) => (
        <button key={id} type="button" className="w-f" aria-pressed={tab === id} onClick={() => onTab(id)}>
          <span>{name}</span>
          <span className="k w-mono">{counts[i]}</span>
        </button>
      ))}
      <span className={`ind${line.on ? " live" : ""}`} aria-hidden="true" style={{ transform: `translateX(${line.x}px)`, width: line.w }} />
    </div>
  );
}

/** The order of the list: a button that opens its own small menu (the owner, of the system's select: "ładniej select") */
function Order({ sort, onSort }: { sort: Sort; onSort: (s: Sort) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = Array.from(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        // Straight from the button no item has the focus yet: down goes to the first, up to the last
        const to = e.key === "ArrowDown" ? i + 1 : i < 0 ? items.length - 1 : i + items.length - 1;
        items[to % items.length]?.focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className={`o-sort${open ? " open" : ""}`} ref={box}>
      <button type="button" className="o-sortb w-f" ref={btn} aria-haspopup="menu" aria-expanded={open} aria-label={`Kolejność ofert: ${SORTS.find((x) => x[0] === sort)?.[1]}`} onClick={() => setOpen(!open)}>
        <span>kolejność</span>
        <b>{SORTS.find((x) => x[0] === sort)?.[1]}</b>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div className="o-sortm" role="menu" aria-label="Kolejność ofert">
        {SORTS.map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="menuitemradio"
            aria-checked={sort === id}
            tabIndex={open ? 0 : -1}
            className="w-f"
            onClick={() => {
              onSort(id);
              setOpen(false);
              btn.current?.focus();
            }}
          >
            <span>{name}</span>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The rest of the list comes by itself: when this line nears the window, the next rows are asked for.
 * It is keyed by the page, so each batch gets a fresh watcher (the old one has done its work).
 */
function MoreOnScroll({ left, onMore }: { left: number; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((hits) => hits.some((h) => h.isIntersecting) && onMore(), { rootMargin: "240px 0px" });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="w-mono" role="status" style={{ padding: "14px 0 4px", borderTop: "1px solid #22201C", fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
      {`${plural(left, ["została", "zostały", "zostało"])} ${left}, wczytują się przy przewijaniu`}
    </div>
  );
}
