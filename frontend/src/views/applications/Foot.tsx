import { NBSP } from "@/ui/format";
import { Arrow } from "@/ui/Shell";

import type { Application } from "./data";
import { OUT, STAGES, type Undo } from "./model";

type Props = {
  /** The application on the sheet */
  app: Application;
  /** Its place in the list of the tab (-1 when it has just left that list) and the list's length */
  idx: number;
  count: number;
  /** The stage change that can still be taken back; its counter's parity restarts the fuse */
  undo: Undo | null;
  undoSeq: number;
  /** Counts the changes of the button's words, so they come up again */
  goSeq: number;
  onBack: () => void;
  onStep: (by: -1 | 1) => void;
  onGo: () => void;
  onUndo: () => void;
};

const SQ = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** The foot belongs to the open application: which one it is, the way to its neighbours, and the one button for the likeliest next stage */
export function Foot({ app, idx, count, undo, undoSeq, goSeq, onBack, onStep, onGo, onUndo }: Props) {
  const closed = !!app.closed;
  const goTxt = closed ? "Otwórz ponownie" : app.reach === 0 ? "Mam rozmowę" : app.reach === 1 ? "Jest oferta" : "Przyjmuję ofertę";
  const goAnim = goSeq % 2 ? "pGoB" : "pGoA";
  const pos = `${idx >= 0 ? `Aplikacja ${idx + 1} z ${count}` : "Aplikacja"} · ${app.closed ? OUT[app.closed][0] : STAGES[app.reach]}`;
  return (
    <div className="a-foot" style={{ marginTop: 56 }}>
      <div className="w-wrap f-wrap" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 24px", paddingTop: 14, paddingBottom: 14 }}>
        <div className="o-nav" style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: "1 1 300px" }}>
          <button type="button" className="o-sq o-back w-f" aria-label="Wróć do listy aplikacji" onClick={onBack}>
            <svg aria-hidden="true" {...SQ}>
              <path d="M19 12H5" />
              <path d="m11 6-6 6 6 6" />
            </svg>
          </button>
          <button type="button" className="o-sq o-step w-f" aria-label="Poprzednia aplikacja" disabled={idx <= 0} onClick={() => onStep(-1)}>
            <svg aria-hidden="true" {...SQ}>
              <path d="m15 6-6 6 6 6" />
            </svg>
          </button>
          <button type="button" className="o-sq o-step w-f" aria-label="Następna aplikacja" disabled={idx < 0 || idx >= count - 1} onClick={() => onStep(1)}>
            <svg aria-hidden="true" {...SQ}>
              <path d="m9 6 6 6-6 6" />
            </svg>
          </button>
          <div className="o-cur" style={{ marginLeft: 6 }} aria-live="polite">
            <span className="n" style={{ display: "flex", flexDirection: "column", gap: 1 }}>
              <span className="w-mono" style={{ fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>{pos}</span>
              <span style={{ fontSize: 14, lineHeight: 1.4, fontWeight: 600, color: "#EFECE5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{app.offer.t}</span>
            </span>
            <span className="u" style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                <span style={{ fontSize: 14, lineHeight: 1.4, color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {undo ? undo.what + NBSP : ""}
                  <span style={{ fontWeight: 600, color: "#EFECE5" }}>{undo ? undo.company : ""}</span>
                </span>
                <span className="o-fuse" aria-hidden="true" style={{ animationName: !undo ? "none" : undoSeq % 2 ? "oFuseA" : "oFuseB" }} />
              </span>
              <button type="button" className="a-lnk w-f" onClick={onUndo} style={{ flex: "none", minHeight: 44, padding: "0 4px", border: 0, borderRadius: 8, background: "transparent", color: "#93A5FF", font: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
                Cofnij
              </button>
            </span>
          </div>
        </div>
        <div className="o-acts" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: "10px 12px", minWidth: 0, marginLeft: "auto" }}>
          {closed ? (
            <button type="button" className="o-act w-f o-go" onClick={onGo} style={{ justifyContent: "center" }}>
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              <span className="p-go" style={{ animationName: goAnim }}>{goTxt}</span>
            </button>
          ) : (
            <button type="button" className="w-b1 w-f o-go" onClick={onGo} style={{ display: "inline-flex", alignItems: "center", gap: 28, boxSizing: "border-box", height: 46, padding: "0 14px 0 18px", border: 0, borderRadius: 10, background: "#F1EEE6", color: "#15140F", font: "inherit", fontSize: 15, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer" }}>
              <span className="p-go" style={{ animationName: goAnim }}>{goTxt}</span>
              <Arrow />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
