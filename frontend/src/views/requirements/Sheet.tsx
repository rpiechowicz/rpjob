import { useState } from "react";

import { Tick } from "@/ui/Shell";

/** One line of the sheet, as the view worked it out */
export type Row = {
  label: string;
  value: string;
  /** The value is still what the CV said */
  cv: boolean;
  /** now: the point you are on. done / todo: the first run's walk. set: the tab, where nothing is walked through */
  state: "now" | "done" | "todo" | "set";
  /** The tab: the line says something else than the saved search, which said `was` */
  changed: boolean;
  was: string;
};

type SheetProps = {
  app: boolean;
  /** The search in a few words, next to "SZUKAM" */
  name: string;
  rows: Row[];
  onPick: (j: number) => void;
  /** The note under the lines: the first run's (how many points are left), or the tab's pair (saved / changed) */
  note: React.ReactNode;
};

/** The search as a sheet of paper with a folded corner: one line per point; the line you pick gets its editor */
export function Sheet({ app, name, rows, onPick, note }: SheetProps) {
  return (
    <section className="a-sheet" aria-label="Twoje wyszukiwanie">
      <span className="a-fold" aria-hidden="true" />
      {/* The head of the sheet, as the CV's has its file (the owner, 2026-12-03: "tu górę bardziej pokaż"): an icon, a small
          caption, and the search in a few words: the level in white, the technologies after it */}
      <div className="q-top">
        <span className="ic" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
        </span>
        <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <span className="w-mono" style={{ fontSize: 12, lineHeight: "14px", letterSpacing: "0.08em", color: "#8C877D" }}>
            SZUKASZ
          </span>
          <span style={{ minWidth: 0, fontSize: 15, lineHeight: "20px", fontWeight: 600, color: "#EFECE5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {name.split(" · ")[0]}
            {name.includes(" · ") ? <span style={{ fontWeight: 400, color: "#B5B0A6" }}>{` · ${name.split(" · ").slice(1).join(" · ")}`}</span> : null}
          </span>
        </span>
      </div>
      <span style={{ display: "block", height: 1, marginTop: 16, background: "rgba(255,255,255,.1)" }} />

      <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {rows.map((r, j) => (
          <li key={r.label}>
            <SheetRow app={app} at={j} row={r} onPick={() => onPick(j)} />
            <span className="q-rule" aria-hidden="true" />
          </li>
        ))}
      </ol>
      {note}
    </section>
  );
}

function SheetRow({ app, at, row, onPick }: { app: boolean; at: number; row: Row; onPick: () => void }) {
  // A value that changed is written in again: every change swaps the keyframes' name, so the animation restarts
  const [ink, setInk] = useState({ value: row.value, n: 0 });
  if (ink.value !== row.value) setInk({ value: row.value, n: ink.n + 1 });
  const done = row.state === "done";
  return (
    <button type="button" className={`q-row w-f ${row.state}${row.changed ? " chg" : ""}`} aria-pressed={row.state === "now"} onClick={onPick}>
      <span className="n w-mono">{done ? <Tick size={14} label="przejrzane" /> : `0${at + 1}`}</span>
      <span className="lb">{row.label}</span>
      <span className="vl" style={{ minWidth: 0, fontSize: 15, fontWeight: 600, lineHeight: 1.35, color: row.state === "todo" ? "#8C877D" : "#EFECE5" }}>
        <span className="q-ink" style={{ animationName: !ink.n ? "none" : ink.n % 2 ? "qInkA" : "qInkB" }}>
          {/* The joining words ("lub", "i") step back, so the names themselves are what is read */}
          {row.value.split(/( lub | i )/).map((part, k) =>
            k % 2 ? (
              <span key={k} style={{ fontSize: 13, fontWeight: 400, color: "#8C877D" }}>
                {part}
              </span>
            ) : (
              part
            ),
          )}
        </span>
        {row.cv ? (
          <span className="w-mono" style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: "#8C877D", whiteSpace: "nowrap" }}>
            z CV
          </span>
        ) : null}
        {app ? (
          <span className="q-was">
            <span className="w-mono" style={{ paddingTop: 3, fontSize: 12, fontWeight: 400, lineHeight: 1.5, color: "#8C877D" }}>
              było: {row.was}
            </span>
          </span>
        ) : null}
      </span>
      {app ? (
        <svg className="q-go" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8C877D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m9 6 6 6-6 6" />
        </svg>
      ) : null}
    </button>
  );
}
