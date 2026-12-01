import { Link } from "react-router";

import { Arrow, PATHS, Tick } from "@/ui/Shell";

import { PANES } from "./data";
import { BackArrow } from "./parts";

const WRAP: React.CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 24px", paddingTop: 14, paddingBottom: 14 };
const GO: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 28, boxSizing: "border-box", height: 46, padding: "0 14px 0 18px", border: 0, borderRadius: 10, background: "#F1EEE6", color: "#15140F", font: "inherit", fontSize: 15, fontWeight: 600, textDecoration: "none", cursor: "pointer" };
const BACK: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, borderRadius: 8, fontSize: 14.5, fontWeight: 600 };

type StartFootProps = {
  sel: number;
  /** The next point still waiting; -1 once all eight were seen */
  next: number;
  onGo: (j: number) => void;
  /** Called as the search is started: what the sheet says becomes the saved search */
  onSearch: () => void;
};

/** The first run's way on: one button that leads to the next point, and to the search once every point was seen */
export function StartFoot({ sel, next, onGo, onSearch }: StartFootProps) {
  const ready = next < 0;
  return (
    <div className="a-foot" style={{ marginTop: 56 }}>
      <div className="w-wrap f-wrap" style={WRAP}>
        {sel === 0 ? (
          <Link to={PATHS.analysis} className="w-f f-bk" aria-label="Wróć do analizy" style={{ ...BACK, textDecoration: "none" }}>
            <BackArrow />
            <span className="tx">Wróć do analizy</span>
          </Link>
        ) : (
          <button type="button" className="a-lnk w-f f-bk" aria-label={`Wróć do punktu: ${PANES[sel - 1]}`} onClick={() => onGo(sel - 1)} style={{ padding: 0, border: 0, background: "transparent", color: "#B5B0A6", font: "inherit", cursor: "pointer", ...BACK }}>
            <BackArrow />
            <span className="tx">{PANES[sel - 1]}</span>
          </button>
        )}
        <div className="f-r" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: "10px 24px", minWidth: 0, marginLeft: "auto" }}>
          <span className="w-mono f-s" aria-live="polite" style={{ fontSize: 12.5, color: ready ? "#7CCFA4" : "#8C877D" }}>
            {ready ? "Wszystkie punkty przejrzane" : `Punkt ${sel + 1} z ${PANES.length}`}
          </span>
          {ready ? (
            <Link to={PATHS.search} className="w-b1 w-f f-go" onClick={onSearch} style={GO}>
              <span className="q-cta">Szukaj ofert</span>
              <Arrow />
            </Link>
          ) : (
            <button type="button" className="w-b1 w-f f-go" onClick={() => onGo(next)} style={GO}>
              {/* The words change with every point: the keyframes' name alternates so they come in again */}
              <span className="q-cta" style={{ animationName: sel % 2 ? "qCtaB" : "qCta" }}>{`Dalej: ${PANES[next]}`}</span>
              <Arrow />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

type AppFootProps = {
  /** "Nowe oferty sprawdzimy …" */
  lastTxt: string;
  /** What changed, kept while the texts fade out after an undo */
  chgTxt: string;
  chgNames: string;
  onClose: () => void;
  onReset: () => void;
  onSave: () => void;
};

/** The tab's foot: what is saved, or what there is to save. On one column also the way back from an open editor */
export function AppFoot({ lastTxt, chgTxt, chgNames, onClose, onReset, onSave }: AppFootProps) {
  return (
    <div className="a-foot q-afoot" style={{ marginTop: 56 }}>
      <div className="w-wrap f-wrap" style={WRAP}>
        <button type="button" className="o-sq q-bk w-f" aria-label="Wróć do listy wymagań" onClick={onClose}>
          <BackArrow />
        </button>
        <button type="button" className="o-sq q-un w-f" aria-label="Cofnij zmiany" onClick={onReset}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
          </svg>
        </button>
        <div className="q-st q-stl" aria-live="polite" style={{ flex: "1 1 300px" }}>
          <span className="a" style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 1 }}>
            <span className="w-mono" style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
              <Tick size={12} />
              Zapisane, bez zmian
            </span>
            <span style={{ fontSize: 14, lineHeight: 1.4, fontWeight: 600, color: "#EFECE5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{lastTxt}</span>
          </span>
          <span className="b" style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
              <span className="w-mono" style={{ fontSize: 12, lineHeight: 1.5, color: "#93A5FF" }}>
                {chgTxt}
              </span>
              <span style={{ fontSize: 14, lineHeight: 1.4, fontWeight: 600, color: "#EFECE5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{chgNames}</span>
            </span>
            <button type="button" className="a-lnk w-f" onClick={onReset} style={{ flex: "none", minHeight: 44, padding: "0 4px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer" }}>
              Cofnij zmiany
            </button>
          </span>
        </div>
        <div className="q-st q-str" style={{ justifyItems: "end", alignItems: "center", marginLeft: "auto" }}>
          <Link to={PATHS.offers} className="a a-lnk w-f" style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 46, borderRadius: 8, fontSize: 14.5, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
            Wróć do ofert
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14" />
              <path d="m13 6 6 6-6 6" />
            </svg>
          </Link>
          <Link to={PATHS.searchAgain} className="b w-b1 w-f f-go" onClick={onSave} style={{ ...GO, whiteSpace: "nowrap" }}>
            <span>Zapisz i szukaj ponownie</span>
            <Arrow />
          </Link>
        </div>
      </div>
    </div>
  );
}
