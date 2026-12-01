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
      <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
        <span className="w-mono" style={{ fontSize: 11.5, lineHeight: "12px", letterSpacing: "0.06em", color: "#8C877D" }}>
          SZUKAM
        </span>
        <span className="w-mono" style={{ minWidth: 0, fontSize: 12, lineHeight: "16px", color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {name}
        </span>
      </div>
      <span style={{ display: "block", height: 1, marginTop: 14, background: "#3A3731" }} />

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
          {row.value}
        </span>
        {row.cv ? (
          <span className="w-mono" style={{ marginLeft: 8, fontSize: 11.5, fontWeight: 400, color: "#8C877D", whiteSpace: "nowrap" }}>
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
