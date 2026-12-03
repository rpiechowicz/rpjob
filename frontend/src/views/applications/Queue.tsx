import { num, plural } from "@/ui/format";

import type { Application } from "./data";
import { band, day, groupOf, type Group, OUT, STAGES, type Undo, waited } from "./model";

/** A section of the queue: the groups of the running applications, then the closed ones */
export type SecId = Group;
const NAME: Record<SecId, string> = { offer: "Oferta na stole", talk: "Rozmowy", wait: "Czekasz na odpowiedź", quiet: "Cisza od ponad 14 dni", closed: "Zamknięte" };
const SHORT: Record<SecId, string> = { offer: "Oferta", talk: "Rozmowy", wait: "Czekasz", quiet: "Cisza", closed: "Zamknięte" };
// Each section's dot: an offer is good news, a talk is cobalt like the stage, silence is orange, the closed ones are quiet
const DOT: Record<SecId, string> = { offer: "#7CCFA4", talk: "#6F86FF", wait: "#B5B0A6", quiet: "#E08A3C", closed: "#57534A" };
export const SEC_ORDER: SecId[] = ["offer", "talk", "wait", "quiet", "closed"];
export const secShort = (id: SecId) => SHORT[id];

type Props = {
  secs: { id: SecId; list: Application[] }[];
  fold: Partial<Record<SecId, boolean>>;
  onFold: (id: SecId) => void;
  sel: string;
  /** Counts the changes of the list; its parity picks the rows' keyframes, so they spring in again */
  listSeq: number;
  mark: { y: number; h: number };
  undo: Undo | null;
  undoSeq: number;
  onUndo: () => void;
  open: number;
  closed: number;
  scrollRef: React.Ref<HTMLDivElement>;
  rowRef: (id: string, el: HTMLButtonElement | null) => void;
  onPick: (id: string) => void;
};

/**
 * The applications as a queue in sections, the same as the offers (the owner, 2026-12-03: "/aplikacje też dopracuj do
 * aktualnego designu"): what needs a move first, the closed ones folded at the end; one line a row; a stage change can be
 * taken back in the queue's foot.
 */
export function Queue(p: Props) {
  let i = 0;
  return (
    <section className="o-list of-q" aria-label="Lista aplikacji">
      <div className="of-scroll" ref={p.scrollRef}>
        <span className="o-mark" aria-hidden="true" style={{ transform: `translateY(${p.mark.y}px)`, height: p.mark.h, opacity: p.mark.h ? 1 : 0 }} />
        {p.secs
          .filter((s) => s.list.length)
          .map((s) => {
            const folded = !!p.fold[s.id];
            return (
              <div key={s.id} className="of-sec">
                <div className={`of-sh${folded ? " fold" : ""}`}>
                  <button type="button" className="of-sht w-f" aria-expanded={!folded} onClick={() => p.onFold(s.id)}>
                    <span className="d" aria-hidden="true" style={{ background: DOT[s.id] }} />
                    <span className="tx w-mono">{NAME[s.id]}</span>
                    <span className="k w-mono">{s.list.length}</span>
                    <span className="ln" aria-hidden="true" />
                  </button>
                  <button type="button" className="cv w-f" aria-label={folded ? "Rozwiń sekcję" : "Zwiń sekcję"} aria-expanded={!folded} onClick={() => p.onFold(s.id)}>
                    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                </div>
                <div className={`of-sb${folded ? " fold" : ""}`}>
                  <div>
                    <ol className="of-rows">
                      {s.list.map((a) => {
                        const o = a.offer;
                        const g = groupOf(a);
                        const on = a.id === p.sel;
                        const days = waited(a);
                        const end = a.closed ? OUT[a.closed][0] : "";
                        const at = i++;
                        return (
                          <li key={a.id} className="o-li">
                            <div>
                              <button
                                type="button"
                                className={`o-row cp w-f${on ? " now" : ""}`}
                                aria-pressed={on}
                                aria-label={`${o.t}, ${o.c}, ${end || STAGES[a.reach]}`}
                                onClick={() => p.onPick(a.id)}
                                ref={(el) => p.rowRef(a.id, el)}
                                style={{ animationName: p.listSeq % 2 ? "oInB" : "oInA", animationDelay: `${Math.min(at, 10) * 24}ms` }}
                              >
                                <span className="sc" aria-hidden="true" style={{ "--c": band(o.s) } as React.CSSProperties}>
                                  {num(o.s)}
                                </span>
                                <span style={{ display: "block", minWidth: 0 }}>
                                  <span className="tt">{o.t}</span>
                                  <span className="me">
                                    <b>{o.c}</b>
                                    {" · "}
                                    <span className={`st${a.closed ? " x" : ""}`}>{end || (g === "quiet" ? "cisza" : STAGES[a.reach].toLowerCase())}</span>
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
                        );
                      })}
                    </ol>
                  </div>
                </div>
              </div>
            );
          })}
        <p className="of-note w-mono">CV wysyłasz zawsze u źródła. Tu jest tylko to, co nam o tym powiesz.</p>
      </div>

      <div className="of-qfoot" aria-live="polite">
        {p.undo ? (
          <div className="ud">
            <span className="t">
              <span className="w-mono">{p.undo.what}</span>
              <b>{p.undo.company}</b>
              <span className="o-fuse" aria-hidden="true" style={{ animationName: p.undoSeq % 2 ? "oFuseA" : "oFuseB" }} />
            </span>
            <button type="button" className="o-act w-f" onClick={p.onUndo}>
              Cofnij
            </button>
          </div>
        ) : (
          <span className="pg">
            <span>
              W toku <b>{p.open}</b>
              {p.closed ? ` · zamknięte ${p.closed}` : ""}
            </span>
          </span>
        )}
      </div>
    </section>
  );
}
