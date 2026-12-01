import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { sheetShape, useSheetWidth } from "@/ui/continuity";
import { plural } from "@/ui/format";
import { Arrow, PATHS } from "@/ui/Shell";

import { ACCEPT, type CvFile, type CvProblem, keepCv, problemFrom, problemWith, sizeText, uploadCv } from "./data";

export type Upload = {
  phase: "idle" | "busy" | "error" | "done";
  /** Progress of the file being sent, 0–100 */
  pct: number;
  /** The name shown while the file comes in */
  name: string;
  problem: CvProblem | null;
  cv: CvFile | null;
};

const START: Upload = { phase: "idle", pct: 0, name: "", problem: null, cv: null };

/** The CV on its way in: `take` checks a file and sends it; a newer file replaces one still being sent */
export function useUpload(): [Upload, (file: File) => void] {
  const [up, setUp] = useState<Upload>(START);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const take = (file: File) => {
    ctl.current?.abort();
    const problem = problemWith(file);
    if (problem) {
      setUp({ ...START, phase: "error", problem });
      return;
    }
    const mine = new AbortController();
    ctl.current = mine;
    setUp({ ...START, phase: "busy", name: file.name });
    uploadCv(file, (pct) => setUp((u) => (mine.signal.aborted ? u : { ...u, pct })), mine.signal).then(
      (cv) => {
        keepCv(cv);
        setUp({ ...START, phase: "done", pct: 100, name: cv.file.name, cv: cv.file });
      },
      (e: unknown) => {
        // After an abort the file that replaced this one already owns the sheet (or the view is gone)
        if (!mine.signal.aborted) setUp({ ...START, phase: "error", problem: problemFrom(e) });
      },
    );
  };
  return [up, take];
}

const COVER: React.CSSProperties = { position: "absolute", inset: 0, boxSizing: "border-box", display: "flex", flexDirection: "column", padding: "17px 18px 8px", textAlign: "left" };
const DROP: React.CSSProperties = { ...COVER, width: "100%", height: "100%", border: 0, borderRadius: 4, background: "transparent", color: "inherit", font: "inherit", cursor: "pointer" };
const HEAD: React.CSSProperties = { marginTop: 44, display: "flex", flexDirection: "column", gap: 6 };
const NAME: React.CSSProperties = { fontSize: 17, lineHeight: "22px", fontWeight: 600, letterSpacing: "-0.01em", color: "#EFECE5" };
const DETAIL: React.CSSProperties = { fontSize: 12, lineHeight: "16px" };
const ONE_LINE: React.CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

function Caption({ color = "#8C877D" }: { color?: string }) {
  return (
    <span className="w-mono" style={{ fontSize: 11.5, lineHeight: "12px", letterSpacing: "0.06em", color }}>
      CV
    </span>
  );
}

/** The page's text, still unread: four grey lines */
function Lines({ color = "#1E1D1A", className }: { color?: string; className?: string }) {
  const line = (width?: string): React.CSSProperties => ({ display: "block", width, height: 5, borderRadius: 3, background: color });
  return (
    <span className={className} aria-hidden="true" style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 9 }}>
      <span style={line()} />
      <span style={line("88%")} />
      <span style={line("94%")} />
      <span style={line("56%")} />
    </span>
  );
}

/** The foot of the empty sheet: what looks like the button (the whole sheet is the button), and what it takes */
function Foot({ label }: { label: string }) {
  return (
    <span className="w-bot" style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
      <span className="w-b1" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 46, padding: "0 14px 0 16px", borderRadius: 10, background: "#F1EEE6", color: "#15140F", fontSize: 15, fontWeight: 600 }}>
        {label}
        <svg className="w-up" aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V5" />
          <path d="m6 11 6-6 6 6" />
        </svg>
      </span>
      <span className="w-mono" style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 40, fontSize: 11.5, lineHeight: 1.2, color: "#8C877D" }}>
        PDF lub DOCX · do 5 MB
      </span>
    </span>
  );
}

/** The sheet the CV is dropped on. One skeleton in every state: caption, title, a line of detail, a rule, the action at the foot */
export function Sheet({ up, take }: { up: Upload; take: (file: File) => void }) {
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const W = useSheetWidth();
  const shape = sheetShape(W);
  const OUTLINE = shape.outline;
  const { phase } = up;
  const open = phase === "idle" || phase === "error";
  const over = dragging && open;

  // A file let go just beside the sheet must not make the browser open it in place of the app
  useEffect(() => {
    const stop = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  const pick = () => input.current?.click();
  const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Emptied, so that picking the same file again still counts as a change
    e.target.value = "";
    if (file) take(file);
  };
  const dragIn = (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragging) setDragging(true);
  };
  const dragOut = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
  };
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) take(file);
  };

  return (
    <div className={`w-sw ${phase}${over ? " over" : ""}${open ? " hot" : ""}`} onDragEnter={dragIn} onDragOver={dragIn} onDragLeave={dragOut} onDrop={drop} style={{ "--sw": `${W}px` } as React.CSSProperties}>
      <svg className="w-sl" aria-hidden="true" width={W} height="385" viewBox={`0 0 ${W} 385`} fill="none">
        <path className="o" d={OUTLINE} />
        <path className="f" d={shape.fold} />
      </svg>
      <input ref={input} type="file" accept={ACCEPT} hidden tabIndex={-1} onChange={onPicked} />

      {phase === "idle" ? (
        <button type="button" className="w-drop w-f" onClick={pick} aria-label="Wgraj CV: kliknij albo upuść plik. PDF lub DOCX, do 5 MB" style={DROP}>
          <Caption />
          {over ? (
            <span style={HEAD}>
              <span style={{ ...NAME, color: "#FFFFFF" }}>Puść, żeby wgrać</span>
              <span className="w-mono" style={{ ...DETAIL, color: "#B8C4FF" }}>
                plik trafi tylko do rpjob
              </span>
            </span>
          ) : (
            <span style={HEAD}>
              <span style={NAME}>Upuść CV tutaj</span>
              <span className="w-mono" style={{ ...DETAIL, color: "#B5B0A6" }}>
                albo wybierz plik z dysku
              </span>
            </span>
          )}
          <span className="w-rule" style={{ display: "block", height: 1, marginTop: 18, background: "#3A3731" }} />
          <Lines />
          <Foot label="Wybierz plik" />
        </button>
      ) : null}

      {phase === "busy" ? (
        <>
          <svg className="w-star" aria-hidden="true" width={W} height="385" viewBox={`0 0 ${W} 385`} fill="none">
            <path className="t3" pathLength={100} d={OUTLINE} />
            <path className="t2" pathLength={100} d={OUTLINE} />
            <path className="t1" pathLength={100} d={OUTLINE} />
          </svg>
          <div role="status" style={COVER}>
            <Caption />
            <span className="w-swap" style={HEAD}>
              <span style={{ ...NAME, ...ONE_LINE }}>{up.name}</span>
              <span className="w-mono w-shiny" style={DETAIL}>
                {up.pct < 100 ? `Wgrywam… ${up.pct}%` : "Czytam plik…"}
              </span>
            </span>
            <span style={{ position: "relative", display: "block", height: 1, marginTop: 18, background: "#3A3731" }}>
              <span className="w-bar" style={{ position: "absolute", left: 0, top: -0.5, height: 2, width: `${up.pct}%`, borderRadius: 1, background: "#F1EEE6" }} />
            </span>
            <Lines />
          </div>
        </>
      ) : null}

      {phase === "error" && up.problem ? (
        <button type="button" className="w-drop w-f" onClick={pick} style={DROP}>
          <Caption />
          <span role="alert" style={HEAD}>
            <span style={NAME}>{up.problem.title}</span>
            <span className="w-mono" style={{ ...DETAIL, color: "#F0A35E" }}>
              {up.problem.hint}
            </span>
          </span>
          <span className="w-rule" style={{ display: "block", height: 1, marginTop: 18, background: "#8A6238" }} />
          <Lines />
          <Foot label="Wybierz inny plik" />
        </button>
      ) : null}

      {phase === "done" && up.cv ? (
        <div className="w-rev">
          <div className="w-paper" style={{ clipPath: shape.paper }}>
            <svg aria-hidden="true" width={W} height="385" viewBox={`0 0 ${W} 385`} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              <path d={shape.paperFold} fill="#D9D5CA" />
            </svg>
            <div style={COVER}>
              <Caption color="#5F5B52" />
              <div style={HEAD}>
                <span style={{ ...NAME, ...ONE_LINE, fontWeight: 700, color: "#15140F" }}>{up.cv.name}</span>
                <span className="w-mono" style={{ ...DETAIL, color: "#5F5B52" }}>
                  {`${up.cv.kind} · ${up.cv.pages} ${plural(up.cv.pages, ["strona", "strony", "stron"])} · ${sizeText(up.cv.bytes)}`}
                </span>
              </div>
              <span style={{ display: "block", height: 1, marginTop: 18, background: "rgba(21,20,15,.16)" }} />
              <Lines className="w-pin" color="rgba(21,20,15,.09)" />
              <div className="w-pin" style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
                <span role="status" style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13.5, lineHeight: 1.4, fontWeight: 600, color: "#1A6E48" }}>
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  Gotowe do analizy
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <Link to={PATHS.analysis} className="w-b2 w-f" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", boxSizing: "border-box", width: "100%", height: 46, padding: "0 14px 0 16px", borderRadius: 10, background: "#15140F", color: "#F1EEE6", fontSize: 15, fontWeight: 600, textDecoration: "none" }}>
                    Analizuj CV
                    <Arrow />
                  </Link>
                  <button type="button" className="w-tx w-f" onClick={pick} style={{ height: 40, padding: 0, border: 0, borderRadius: 8, background: "transparent", color: "#5F5B52", font: "inherit", fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}>
                    Zmień plik
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
