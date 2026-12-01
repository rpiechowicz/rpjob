import { Link } from "react-router";

import { cap } from "@/ui/format";
import { Arrow, PATHS } from "@/ui/Shell";
import type { CvProblem } from "@/views/welcome/data";

const WRAP: React.CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 24px", paddingTop: 14, paddingBottom: 14 };
const GO: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 28, boxSizing: "border-box", height: 46, padding: "0 14px 0 18px", borderRadius: 10, background: "#F1EEE6", color: "#15140F", fontSize: 15, fontWeight: 600, textDecoration: "none" };
const SMALL: React.CSSProperties = { fontSize: 12, lineHeight: 1.5, color: "#8C877D" };
const NAME: React.CSSProperties = { fontSize: 14, lineHeight: 1.4, fontWeight: 600, color: "#EFECE5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const STACK: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 1 };

function Again() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

/** The first run's way on: back to another CV, on to the requirements with what was picked */
export function StartFoot({ picked }: { picked: string[] }) {
  return (
    <div className="a-foot" style={{ marginTop: 56 }}>
      <div className="w-wrap f-wrap" style={WRAP}>
        <Link to={PATHS.welcome} className="w-f f-bk" aria-label="Wgraj inne CV" style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, borderRadius: 8, fontSize: 14.5, fontWeight: 600, textDecoration: "none" }}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5" />
            <path d="m11 6-6 6 6 6" />
          </svg>
          <span className="tx">Wgraj inne CV</span>
        </Link>
        <div className="f-r" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: "10px 24px", minWidth: 0, marginLeft: "auto" }}>
          <span className="f-s" style={{ fontSize: 13.5, lineHeight: 1.5, color: "#8C877D" }}>
            Szukasz w: <span style={{ color: "#EFECE5", fontWeight: 600 }}>{picked.length ? picked.join(", ") : "jeszcze nic"}</span>
          </span>
          <Link to={PATHS.requirements} className="w-b1 w-f f-go" style={GO}>
            Dalej: czego szukasz
            <Arrow />
          </Link>
        </div>
      </div>
    </div>
  );
}

type AppFootProps = {
  /** The new file's name */
  file: string;
  /** What the busy button says: kept while it fades out, so it does not go blank */
  busyText: string;
  /** Why the last file picked could not become the new CV */
  problem: CvProblem | null;
  onUpload: () => void;
  onKeep: () => void;
  /** Called as the new CV is saved, on the way to the search that counts the offers again */
  onSave: () => void;
};

/** The tab's foot: one place, three states (the root's ph-rest / ph-busy / ph-new picks which shows) */
export function AppFoot({ file, busyText, problem, onUpload, onKeep, onSave }: AppFootProps) {
  return (
    <div className="a-foot c-afoot" style={{ marginTop: 56 }}>
      <div className="w-wrap f-wrap" style={WRAP}>
        <button type="button" className="o-sq c-un w-f" aria-label="Zostań przy poprzednim CV" onClick={onKeep}>
          <Again />
        </button>
        <div className="c-st c-stl" aria-live="polite" style={{ flex: "1 1 300px", alignItems: "center" }}>
          <span className="r" style={STACK}>
            <span className="w-mono" role={problem ? "alert" : undefined} style={problem ? { ...SMALL, color: "#F0A35E" } : SMALL}>
              {problem ? problem.title : "Masz nowszą wersję CV?"}
            </span>
            <span style={NAME}>{problem ? cap(problem.hint) : "Wgraj ją, a pokażemy, co się zmieniło"}</span>
          </span>
          <span className="u" style={STACK}>
            <span className="w-mono" style={SMALL}>
              Nowy plik
            </span>
            <span style={NAME}>{file}</span>
          </span>
          <span className="n" style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <span style={{ ...STACK, minWidth: 0 }}>
              <span className="w-mono" style={{ ...SMALL, color: "#93A5FF" }}>
                Nowe CV, jeszcze nie zapisane
              </span>
              <span style={NAME}>{file}</span>
            </span>
            <button type="button" className="a-lnk w-f" onClick={onKeep} style={{ flex: "none", minHeight: 44, padding: "0 4px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer" }}>
              Zostań przy poprzednim
            </button>
          </span>
        </div>
        <div className="c-st c-str" style={{ justifyItems: "stretch", alignItems: "center", marginLeft: "auto" }}>
          <button type="button" className="r o-act w-f" onClick={onUpload}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 16V4" />
              <path d="m7 9 5-5 5 5" />
              <path d="M5 20h14" />
            </svg>
            Wgraj nowe CV
          </button>
          <span className="u o-act c-busy" role="status">
            <span className="w-shiny">{busyText}</span>
          </span>
          <Link to={PATHS.searchAgain} className="n w-b1 w-f f-go" onClick={onSave} style={{ ...GO, justifyContent: "space-between", whiteSpace: "nowrap" }}>
            <span>Zapisz i przelicz oferty</span>
            <Arrow />
          </Link>
        </div>
      </div>
    </div>
  );
}
