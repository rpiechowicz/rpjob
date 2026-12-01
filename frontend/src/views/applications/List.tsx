import { apiUrl } from "@/server";
import { Fragment } from "react";
import { Link } from "react-router";

import { dayLong, num, plural } from "@/ui/format";
import { Arrow, PATHS } from "@/ui/Shell";

import type { Application } from "./data";
import { band, day, groupOf, GROUPS, OUT, STAGES, type Tab, waited } from "./model";

type Props = {
  /** Every application, and the ones of the tab in the order of the list */
  apps: Application[];
  list: Application[];
  tab: Tab;
  /** The application whose sheet is open */
  sel: string;
  /** Counts the changes of the list; its parity picks the rows' keyframes, so they spring in again */
  listSeq: number;
  /** The highlight under the open application's row */
  mark: { y: number; h: number };
  rowsRef: React.Ref<HTMLOListElement>;
  rowRef: (id: string, el: HTMLButtonElement | null) => void;
  onPick: (id: string) => void;
  onTab: (tab: Tab) => void;
};

/** The list: the running applications grouped by what needs a move, or the closed ones; before any CV was sent, how an offer gets here */
export function List({ apps, list, tab, sel, listSeq, mark, rowsRef, rowRef, onPick, onTab }: Props) {
  return (
    <section className="o-list" aria-label="Lista aplikacji" style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
      {apps.length ? (
        <Rows apps={apps} list={list} tab={tab} sel={sel} listSeq={listSeq} mark={mark} rowsRef={rowsRef} rowRef={rowRef} onPick={onPick} onTab={onTab} />
      ) : (
        <HowItWorks />
      )}
    </section>
  );
}

function Rows({ apps, list, tab, sel, listSeq, mark, rowsRef, rowRef, onPick, onTab }: Props) {
  const openN = apps.filter((a) => !a.closed).length;
  const closedN = apps.length - openN;
  const firstDay = apps.reduce((m, x) => Math.min(m, x.d[0]), Infinity);
  const tabs: [Tab, string, number][] = [
    ["open", "W toku", openN],
    ["closed", "Zamknięte", closedN],
  ];
  let last = "";
  return (
    <>
      <div className="list-head">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minHeight: 44 }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: 12, minWidth: 0 }}>
          <span className="w-mono" style={{ flex: "none", fontSize: 11.5, lineHeight: "12px", letterSpacing: "0.06em", color: "#8C877D" }}>WYSŁANE CV</span>
          <span className="w-mono" style={{ minWidth: 0, fontSize: 12, lineHeight: "16px", color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {`${apps.length} od ${dayLong(firstDay)} · ${openN} w toku`}
          </span>
        </span>
        <span style={{ flex: "none", display: "inline-flex", alignItems: "center", gap: 20 }}>
          {apps.length ? (
            <a href={apiUrl("/applications/export.csv")} download className="w-f" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, borderRadius: 6, fontSize: 13.5, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap", color: "#B5B0A6" }}>
              Eksport CSV
            </a>
          ) : null}
          <Link to={PATHS.offers} className="w-f" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, borderRadius: 6, fontSize: 13.5, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
            Szukaj kolejnych
          </Link>
        </span>
      </div>
      <div className="o-bar" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 16px", padding: "12px 0 14px", borderTop: "1px solid #2B2924" }}>
        <div className="q-seg" role="group" aria-label="Które aplikacje pokazać">
          {tabs.map(([id, name, n]) => (
            <button key={id} type="button" className="w-f" aria-pressed={tab === id} onClick={() => onTab(id)}>
              <span>{name}</span>
              <span className="k w-mono">{n}</span>
            </button>
          ))}
        </div>
        <span className="w-mono o-sortl" style={{ fontSize: 12, color: "#8C877D" }}>
          {tab === "closed" ? "ostatnio zamknięte na górze" : "najpierw to, co pilne"}
        </span>
      </div>
      </div>

      <ol className="o-rows" ref={rowsRef}>
        <li aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          <span className="o-mark" style={{ transform: `translateY(${mark.y}px)`, height: mark.h, opacity: mark.h ? 1 : 0 }} />
        </li>
        {list.map((a, i) => {
          const o = a.offer;
          const g = groupOf(a);
          const on = a.id === sel;
          const days = waited(a);
          const end = a.closed ? OUT[a.closed][0] : "";
          const grp = tab === "open" && g !== last ? GROUPS.find((x) => x.id === g) : undefined;
          const first = !last;
          if (grp) last = g;
          return (
            <Fragment key={a.id}>
              {grp ? (
                <li className={`o-grp${first ? " first" : ""}`}>
                  <span className="w-mono" style={{ fontSize: 11, lineHeight: 1.5, letterSpacing: "0.08em", textTransform: "uppercase", color: grp.fg }}>{grp.title}</span>
                  <span aria-hidden="true" style={{ flex: "1 1 auto", height: 1, background: "#2B2924" }} />
                  <span className="w-mono" style={{ fontSize: 11.5, color: "#B5B0A6" }}>{list.filter((x) => groupOf(x) === g).length}</span>
                </li>
              ) : null}
              <li className="o-li">
                <div>
                  <button
                    type="button"
                    className={`o-row w-f${on ? " now" : ""}`}
                    aria-pressed={on}
                    aria-label={`${o.t}, ${o.c}, ${end || STAGES[a.reach]}`}
                    onClick={() => onPick(a.id)}
                    ref={(el) => rowRef(a.id, el)}
                    style={{ animationName: listSeq % 2 ? "oInB" : "oInA", animationDelay: `${i * 28}ms` }}
                  >
                    <span className="sc" aria-hidden="true" style={{ "--c": band(o.s) } as React.CSSProperties}>
                      {num(o.s)}
                    </span>
                    <span style={{ display: "block", minWidth: 0 }}>
                      <span className="tt">{o.t}</span>
                      <span className="me">
                        <b>{o.c}</b> · {o.mode}
                      </span>
                      <span className="ch">
                        <span className={`p-st ${a.closed ? "x" : g === "quiet" ? "q" : a.reach === 2 ? "s3" : a.reach === 1 ? "s2" : ""}`}>{end || (g === "quiet" ? "Cisza" : STAGES[a.reach])}</span>
                        <span className="mo w-mono">{o.pay ? `${o.pay.short} ${o.pay.shortTerms}` : ""}</span>
                      </span>
                    </span>
                    <span className="pr">
                      <span className="am" style={{ color: g === "quiet" ? "#F0A35E" : a.closed ? "#B5B0A6" : "#EFECE5" }}>
                        {a.closed ? day(a.dc ?? 0) : a.reach ? a.short || "bez terminu" : days <= 0 ? "dziś" : `${days} ${plural(days, ["dzień", "dni", "dni"])}`}
                      </span>
                      <span className="un">
                        {a.closed ? "zamknięta" : a.reach === 2 ? "czas na odpowiedź" : a.reach === 1 ? (a.next || "Rozmowa").toLowerCase() : g === "quiet" ? "bez odpowiedzi" : "od wysłania CV"}
                      </span>
                    </span>
                  </button>
                </div>
              </li>
            </Fragment>
          );
        })}
      </ol>
      {list.length ? null : (
        <p className="w-fade" style={{ margin: 0, padding: "28px 0", borderTop: "1px solid #22201C", fontSize: 14.5, lineHeight: 1.55, color: "#B5B0A6" }}>
          {tab === "closed" ? "Nic tu jeszcze nie ma. Tu trafią aplikacje, które się skończą." : "Wszystkie aplikacje są zamknięte. Nowe pojawią się, gdy wyślesz kolejne CV."}
        </p>
      )}

      <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px solid #2B2924" }}>
        <span className="w-mono" style={{ fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>CV wysyłasz zawsze u źródła. Tu jest tylko to, co nam o tym powiesz.</span>
      </div>
    </>
  );
}

const HOW: [string, string][] = [
  ["Klikasz „Aplikuj” przy ofercie", "Otwiera się ogłoszenie u źródła i tam wysyłasz CV. Przez rpjob nic nie idzie."],
  ["Wracasz, a my pytamy, czy CV poszło", "Jedno kliknięcie: „Tak, wysłane” albo „Jeszcze nie”."],
  ["Oferta dostaje tu swoją kartkę", "Etap, co dalej, historia i notatka. Po 14 dniach ciszy przypomnimy, że warto się odezwać."],
];

/** Before any CV was sent: the three steps that bring an offer here, and the way to the offers */
function HowItWorks() {
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", minHeight: 44 }}>
        <h2 style={{ margin: 0, fontSize: 17, lineHeight: 1.3, fontWeight: 600, letterSpacing: "-0.01em", color: "#EFECE5" }}>Jak oferta trafia tutaj</h2>
      </div>
      <ol className="p-how" style={{ borderBottom: "1px solid #22201C" }}>
        {HOW.map(([head, body]) => (
          <li key={head}>
            <span>
              <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: "#EFECE5" }}>{head}</span>
              <span style={{ display: "block", marginTop: 2, fontSize: 13.5, lineHeight: 1.5, color: "#B5B0A6" }}>{body}</span>
            </span>
          </li>
        ))}
      </ol>
      <div style={{ paddingTop: 20 }}>
        <Link to={PATHS.offers} className="w-b1 w-f" style={{ display: "inline-flex", alignItems: "center", gap: 28, boxSizing: "border-box", height: 46, padding: "0 14px 0 18px", borderRadius: 10, background: "#F1EEE6", color: "#15140F", fontSize: 15, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
          Przejdź do ofert
          <Arrow />
        </Link>
      </div>
    </>
  );
}
