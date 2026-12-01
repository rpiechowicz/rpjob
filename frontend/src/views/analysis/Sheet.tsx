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
  return (
    <aside className="a-sheet" aria-label="Twoje CV">
      <span className="a-fold" aria-hidden="true" />
      <div className="a-sin">
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span className="w-mono" style={{ fontSize: 11.5, lineHeight: "12px", letterSpacing: "0.06em", color: "#8C877D" }}>
            CV
          </span>
          <span className="w-mono" style={{ minWidth: 0, fontSize: 12, lineHeight: "16px", color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {fileText}
          </span>
        </div>
        <span style={{ position: "relative", display: "block", height: 1, marginTop: 14, background: "#3A3731" }}>
          <span className="a-bar" style={{ position: "absolute", left: 0, top: -0.5, height: 2, width: `${percent}%`, borderRadius: 1, background: "#F1EEE6", opacity: barOn ? 1 : 0 }} />
        </span>
        <ul aria-label="Co jest zaznaczone" style={{ listStyle: "none", margin: "12px 0 0", padding: 0, display: "flex", flexWrap: "wrap", gap: "4px 16px", fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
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

        <div className={`a-cv${sending ? " up" : ""}`} style={{ marginTop: 18, animationName: !swap ? "none" : swap % 2 ? "aSwapA" : "aSwapB" }}>
          {scanning ? <span className="a-beam" aria-hidden="true" style={{ top: `calc(${beam}% - 72px)` }} /> : null}

          <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
            <span style={{ fontSize: 19, lineHeight: 1.3, fontWeight: 700, letterSpacing: "-0.01em", color: "#EFECE5" }}>{head.name}</span>
            {/* The first line under the name is the title; what follows (city, contact) steps back */}
            {head.lines.map((line, i) => (
              <span key={i} style={i ? { color: "#8C877D", overflowWrap: "anywhere" } : { fontSize: 13.5, fontWeight: 600, color: "#B5B0A6" }}>
                {text(line)}
              </span>
            ))}
          </div>

          {paper.map((sec, si) => (
            <Fragment key={si}>
              <div className={`a-sech${marks.sections ? " on" : ""}`} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 18 }}>
                <span className="tx w-mono" style={{ fontSize: 11, lineHeight: 1.5, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8C877D" }}>
                  {sec.title}
                </span>
                <span className="ln" aria-hidden="true" style={{ flex: "1 1 auto", height: 1, background: "#2B2924" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 8 }}>
                {sec.items.map((it, ii) => (
                  <div key={ii} style={{ display: "flex", flexDirection: "column" }}>
                    {it.role ? (
                      <>
                        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
                          <span style={{ minWidth: 0, fontSize: 13, fontWeight: 600, color: "#EFECE5" }}>
                            <span className={`mk${at("@roles")}`}>{it.role}</span>
                          </span>
                          <span className="w-mono" style={{ flex: "none", fontSize: 11.5, whiteSpace: "nowrap" }}>
                            <span className={`mk${marks.dates ? " dt" : ""}${at("@dates")}`}>{it.dates}</span>
                          </span>
                        </div>
                        <span style={{ color: "#8C877D" }}>{it.company}</span>
                      </>
                    ) : null}
                    {it.lines.map((line, li) => (
                      <div key={li} style={{ display: "flex", gap: 7 }}>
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
      </div>
    </aside>
  );
}
