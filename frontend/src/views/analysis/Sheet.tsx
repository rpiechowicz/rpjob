import { Fragment } from "react";

import type { Head, Line, PaperSection, Piece } from "./data";

/** What the reading has marked so far: each rule turns its kind of find on */
export type Marks = { sections: boolean; tech: boolean; dates: boolean; level: boolean; lang: boolean };

type Props = {
  fileText: string;
  /** The top of the page: the name, then the lines under it (title, city, contact) */
  head: Head;
  paper: PaperSection[];
  marks: Marks;
  /** A technology's name, or one of the profile's facts (@dates, @level, @roles, @city, @lang): its place in the CV is outlined */
  hover: string | null;
  /** Technologies the search is after: tinted solid */
  picks: Record<string, boolean>;
  /** A newer CV is on the sheet, read: what it adds (`freshOf`, by name) is green */
  fresh: boolean;
  freshOf: Record<string, string>;
  /** The unsure skills the person confirmed, by name: each becomes a technology like the others */
  confirmed: Record<string, boolean>;
  /** The bar under the file's name, 0–100, and whether it shows */
  percent: number;
  barOn: boolean;
  /** The beam goes down the page while it is read; `beam` is how far, 0–100 */
  scanning: boolean;
  beam: number;
  /** The old page steps back while a new file is sent */
  sending: boolean;
  swap: number;
};

/** The CV sheet, open: the page as text, with what the rules found marked in it */
export function Sheet({ fileText, head, paper, marks, hover, picks, fresh, freshOf, confirmed, percent, barOn, scanning, beam, sending, swap }: Props) {
  const at = (key: string) => (hover === key ? " hl" : "");
  const mark = (p: Piece): string | undefined => {
    // A technology is known by its name in the dictionary, however the CV spells it ("TS", "Typescript")
    const name = p.n ?? p.t;
    if (p.k === "tech") {
      const on = marks.tech ? ` t${picks[name] ? " p" : ""}${fresh && freshOf[name] === "nowa" ? " n" : ""}` : "";
      return `mk${on}${hover ? (hover === name ? " hl" : " dim") : ""}`;
    }
    if (p.k === "ask") return `mk${marks.tech ? (confirmed[name] ? " t" : " q") : ""}${hover ? (hover === name ? " hl" : " dim") : ""}`;
    if (p.k === "lang") return `mk${marks.lang ? " l" : ""}${at("@lang")}`;
    if (p.k === "city") return `mk${marks.lang ? " l" : ""}${at("@city")}`;
    if (p.k === "level") return `mk${marks.level ? " dt" : ""}${at("@level")}`;
    if (p.k === "date") return `mk${marks.dates ? " dt" : ""}`;
    return undefined;
  };
  const text = (line: Line) =>
    line.p.map((p, pi) => (
      <span key={pi} className={mark(p)}>
        {p.t}
      </span>
    ));
  // A PDF breaks a paragraph where its own page was narrow; here the sheet has another width, so a line that was cut in the
  // middle of a sentence (long, with no full stop at its end) runs on into the next one instead of breaking twice
  const flow = (lines: Line[]): Line[] => {
    const out: Line[] = [];
    for (const line of lines) {
      const prev = out[out.length - 1];
      const was = prev ? prev.p.map((x) => x.t).join("").trimEnd() : "";
      const cut = !!prev && !line.dot && !line.label && !prev.label && was.length >= 40 && !/[.:;!?]$/.test(was);
      if (cut) out[out.length - 1] = { ...prev, p: [...prev.p, { t: " " } as Piece, ...line.p] };
      else out.push(line);
    }
    return out;
  };
  return (
    <aside className="a-sheet" aria-label="Twoje CV">
      <span className="a-fold" aria-hidden="true" />
      <div className="a-sin">
        {/* The file at the head of the sheet: its icon, its name, how long it is */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8C9EFF" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
            <path d="M14 3v5h5" />
            <path d="M9 13h6M9 17h4" />
          </svg>
          <span style={{ minWidth: 0, fontSize: 14, lineHeight: "20px", fontWeight: 600, color: "#EFECE5", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{fileText.split(" · ")[0]}</span>
          {fileText.includes(" · ") ? (
            <span className="w-mono" style={{ flex: "none", marginLeft: "auto", fontSize: 12, color: "#8C877D", whiteSpace: "nowrap" }}>
              {fileText.split(" · ").slice(1).join(" · ")}
            </span>
          ) : null}
        </div>
        <span style={{ position: "relative", display: "block", height: 1, marginTop: 14, background: "#3A3731" }}>
          <span className="a-bar" style={{ position: "absolute", left: 0, top: -0.5, height: 2, width: `${percent}%`, borderRadius: 1, background: "#F1EEE6", opacity: barOn ? 1 : 0 }} />
        </span>

        <div className={`a-cv${sending ? " up" : ""}`} style={{ marginTop: 22, animationName: !swap ? "none" : swap % 2 ? "aSwapA" : "aSwapB" }}>
          {scanning ? <span className="a-beam" aria-hidden="true" style={{ top: `calc(${beam}% - 72px)` }} /> : null}

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 22, lineHeight: 1.3, fontWeight: 700, letterSpacing: "-0.01em", color: "#EFECE5" }}>{head.name}</span>
            {/* The first line under the name is the title; what follows (city, contact) steps back */}
            {head.lines.map((line, i) => (
              <span key={i} style={i ? { fontSize: 13, lineHeight: 1.7, color: "#8C877D", overflowWrap: "anywhere" } : { marginBottom: 6, fontSize: 15, lineHeight: 1.5, fontWeight: 600, color: "#C9D1FF" }}>
                {text(line)}
              </span>
            ))}
          </div>

          {paper.map((sec, si) => (
            <Fragment key={si}>
              <div className={`a-sech${marks.sections ? " on" : ""}`} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 34 }}>
                {/* The same head a section has on every sheet of the app: a dot, the name in small capitals, a rule */}
                <span aria-hidden="true" style={{ flex: "none", width: 5, height: 5, borderRadius: 1.5, background: "#4460F0" }} />
                <span className="tx w-mono" style={{ fontSize: 12, lineHeight: 1.5, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8C877D" }}>
                  {sec.title}
                </span>
                <span className="ln" aria-hidden="true" style={{ flex: "1 1 auto", height: 1, background: "#2B2924" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 22, marginTop: 16 }}>
                {sec.items.map((it, ii) => (
                  <div key={ii} className={it.role ? "a-job" : undefined} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    {it.role ? (
                      <>
                        {/* A post reads top down: its title, then the company and the dates on one quiet line under it
                            (the owner, 2026-12-03: "ułóż razem, jedno pod drugim jakoś kompaktowo") */}
                        <span style={{ fontSize: 15, lineHeight: 1.4, fontWeight: 600, color: "#EFECE5" }}>
                          <span className={`mk${at("@roles")}`}>{it.role}</span>
                        </span>
                        <span style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "0 8px", marginBottom: 6, fontSize: 13, lineHeight: 1.5, color: "#8C877D" }}>
                          {it.company ? <span>{it.company}</span> : null}
                          {it.company && it.dates ? <span aria-hidden="true">·</span> : null}
                          <span className="w-mono a-when" style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                            <span className={`mk${marks.dates ? " dt" : ""}${at("@dates")}`}>{it.dates}</span>
                          </span>
                        </span>
                      </>
                    ) : null}
                    {flow(it.lines).map((line, li) => (
                      <div key={li} style={{ display: "flex", gap: 9, ...(line.label && li ? { marginTop: 10 } : null) }}>
                        {line.dot ? (
                          <span aria-hidden="true" style={{ flex: "none", color: "#57534A" }}>
                            •
                          </span>
                        ) : null}
                        {/* A skill group's name ("Frontend", "Cloud / DevOps") reads as a small heading over its line */}
                        <span style={{ minWidth: 0, overflowWrap: "anywhere", ...(line.label ? { fontWeight: 600, color: "#B5B0A6" } : null) }}>{text(line)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </Fragment>
          ))}
        </div>

        {/* What the marks mean, at the foot of the page: a key to look up, not a head to read first */}
        <div style={{ marginTop: 34, paddingTop: 16, borderTop: "1px solid rgba(255,255,255,.07)" }}>
          <span className="w-mono" style={{ fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8C877D" }}>
            Oznaczenia
          </span>
        <ul aria-label="Co jest zaznaczone" style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "flex", flexWrap: "wrap", gap: "6px 18px", fontSize: 13, lineHeight: 1.5, color: "#8C877D" }}>
          <li>
            <span className="mk t key">technologie</span>
          </li>
          <li>
            <span className="mk dt key flat">daty</span>
          </li>
          <li>
            <span className="mk l key flat">języki i miasto</span>
          </li>
          <li>
            <span className="mk q key flat">do potwierdzenia</span>
          </li>
          {fresh ? (
            <li className="w-pop">
              <span className="mk t n key">nowe w tym CV</span>
            </li>
          ) : null}
        </ul>
        </div>
      </div>
    </aside>
  );
}
