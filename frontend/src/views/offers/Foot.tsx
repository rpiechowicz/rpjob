import { portalOf } from "@/ui/format";
import { Link } from "react-router";

import { PATHS } from "@/ui/Shell";

type Props = {
  /** "Oferta 3 z 82", and the open offer's title under it */
  posTxt: string;
  title: string;
  /** The advert's address */
  href: string;
  noPrev: boolean;
  noNext: boolean;
  saved: boolean;
  /** The rejected offers are shown: the reject button brings the open one back */
  restore: boolean;
  /** The CV already went to the open offer: the button only leads to the advert */
  sent: boolean;
  /** The rejected offer's title while it can still be taken back; undoSeq's parity restarts the fuse */
  undoTitle: string | null;
  undoSeq: number;
  /** The company the thanks name, once the dialog was answered "Tak" */
  thanksFor: string | null;
  onBack: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReject: () => void;
  onUndo: () => void;
  onSave: () => void;
  onApply: () => void;
};

const stroke = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** The foot belongs to the open offer: which one it is, the way to its neighbours, and what to do with it */
export function Foot(p: Props) {
  return (
    <div className="a-foot" style={{ marginTop: 56 }}>
      <div className="w-wrap f-wrap" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 24px", paddingTop: 14, paddingBottom: 14 }}>
        <div className="o-nav" style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: "1 1 300px" }}>
          <button type="button" className="o-sq o-back w-f" aria-label="Wróć do listy ofert" onClick={p.onBack}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" strokeWidth="2" {...stroke}>
              <path d="M19 12H5" />
              <path d="m11 6-6 6 6 6" />
            </svg>
          </button>
          <button type="button" className="o-sq o-step w-f" aria-label="Poprzednia oferta" disabled={p.noPrev} onClick={p.onPrev}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" strokeWidth="2" {...stroke}>
              <path d="m15 6-6 6 6 6" />
            </svg>
          </button>
          <button type="button" className="o-sq o-step w-f" aria-label="Następna oferta" disabled={p.noNext} onClick={p.onNext}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" strokeWidth="2" {...stroke}>
              <path d="m9 6 6 6-6 6" />
            </svg>
          </button>
          <div className="o-cur" style={{ marginLeft: 6 }} aria-live="polite">
            <span className="n" style={{ display: "flex", flexDirection: "column", gap: 1 }}>
              <span className="w-mono" style={{ fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
                {p.posTxt}
              </span>
              <span style={{ fontSize: 14, lineHeight: 1.4, fontWeight: 600, color: "#EFECE5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.title}</span>
            </span>
            <span className="u" style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                <span style={{ fontSize: 14, lineHeight: 1.4, color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  Odrzucona: <span style={{ fontWeight: 600, color: "#EFECE5" }}>{p.undoTitle ?? ""}</span>
                </span>
                <span className="o-fuse" aria-hidden="true" style={{ animationName: p.undoTitle === null ? "none" : p.undoSeq % 2 ? "oFuseA" : "oFuseB" }} />
              </span>
              <button type="button" className="a-lnk w-f" onClick={p.onUndo} style={{ flex: "none", minHeight: 44, padding: "0 4px", border: 0, borderRadius: 8, background: "transparent", color: "#93A5FF", font: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
                Cofnij
              </button>
            </span>
            <span className="k" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px" }}>
              {p.thanksFor !== null ? (
                <>
                  <span className="w-pop" style={{ display: "flex", flexDirection: "column", flex: "1 1 190px", gap: 1, minWidth: 0 }}>
                    <span className="w-mono" style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, lineHeight: 1.5, color: "#7CCFA4" }}>
                      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" strokeWidth="2.8" {...stroke}>
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                      Zapisane
                    </span>
                    <span style={{ fontSize: 14, lineHeight: 1.4, fontWeight: 600, color: "#EFECE5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.thanksFor} ma już kartkę w Aplikacjach</span>
                  </span>
                  <Link to={PATHS.applications} className="a-lnk w-f" style={{ flex: "none", display: "inline-flex", alignItems: "center", minHeight: 44, borderRadius: 8, color: "#93A5FF", fontSize: 14, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
                    Zobacz kartkę
                  </Link>
                </>
              ) : null}
            </span>
          </div>
        </div>
        <div className="o-acts" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: "10px 12px", minWidth: 0, marginLeft: "auto" }}>
          <button type="button" className="o-act q w-f" aria-label={p.restore ? "Przywróć tę ofertę" : "Odrzuć tę ofertę"} onClick={p.onReject}>
            {p.restore ? (
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 14 4 9l5-5" />
                <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
              </svg>
            ) : (
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M6 6l12 12" />
                <path d="M18 6 6 18" />
              </svg>
            )}
            <span key={+p.restore} className="tx go-tx">{p.restore ? "Przywróć" : "Odrzuć"}</span>
          </button>
          <button type="button" className="o-act w-f" aria-pressed={p.saved} aria-label={p.saved ? "Zapisana. Usuń z zapisanych" : "Zapisz tę ofertę"} onClick={p.onSave}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
              <path className="o-bm" d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z" />
            </svg>
            <span key={+p.saved} className="tx go-tx">{p.saved ? "Zapisana" : "Zapisz"}</span>
          </button>
          <a href={p.href} target="_blank" rel="noopener" className="w-b1 w-f o-go" title={`Otworzy ogłoszenie w ${portalOf(p.href)}`} aria-disabled={p.href === "#" || undefined}
            onClick={(e) => {
              // No offer on the sheet: the link leads nowhere, and must not open the app in a new tab
              if (p.href === "#") e.preventDefault();
              else p.onApply();
            }} style={{ display: "inline-flex", alignItems: "center", gap: 22, boxSizing: "border-box", height: 46, padding: "0 14px 0 18px", borderRadius: 10, background: "#F1EEE6", color: "#15140F", fontSize: 15, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
            <span>
              {p.sent ? "Ogłoszenie" : "Aplikuj"}
              <span className="lg">{` w ${portalOf(p.href)}`}</span>
            </span>
            <svg className="w-arr" aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" strokeWidth="2.2" {...stroke}>
              <path d="M7 17 17 7" />
              <path d="M8 7h9v9" />
            </svg>
          </a>
        </div>
      </div>
    </div>
  );
}
