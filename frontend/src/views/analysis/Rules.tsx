import { Tick } from "@/ui/Shell";

import { type Rule, RULE_MS } from "./data";

const H2: React.CSSProperties = { margin: 0, fontSize: 17, lineHeight: 1.3, fontWeight: 600, letterSpacing: "-0.01em", color: "#EFECE5" };
const LINK: React.CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 8px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer" };

type Props = {
  rules: Rule[];
  /** The reading's clock, in ms, and whether it has ended */
  t: number;
  done: boolean;
  /** Something is on its way (a file being sent, or the reading): the heading shines and counts */
  busy: boolean;
  busyText: string;
  percent: number;
  doneText: string;
  open: boolean;
  onToggle: () => void;
  /** The first run can show the reading again */
  onReplay?: () => void;
  /** The app's tab: a line under the heading, one text per phase */
  sub?: { rest: string; busy: string; fresh: string };
};

/** The reading itself: its heading, and the six rules ticked one after another, each typing what it found */
export function Rules({ rules, t, done, busy, busyText, percent, doneText, open, onToggle, onReplay, sub }: Props) {
  const [step, into] = stepAt(t);
  return (
    <section aria-label="Odczyt CV">
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "6px 16px", minHeight: 44 }}>
        {busy ? (
          <>
            <h2 style={H2}>
              <span className="w-shiny">{busyText}</span>
            </h2>
            <span className="w-mono" role="status" style={{ fontSize: 12.5, color: "#B5B0A6" }}>
              {percent}%
            </span>
          </>
        ) : (
          <>
            <h2 className="w-pop" style={{ ...H2, display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              <Tick size={15} />
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{doneText}</span>
            </h2>
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <button type="button" className="a-lnk w-f" aria-expanded={open} onClick={onToggle} style={LINK}>
                {open ? "Ukryj reguły" : `Pokaż ${rules.length} reguł`}
              </button>
              {onReplay ? (
                <button type="button" className="a-lnk w-f" onClick={onReplay} style={{ ...LINK, gap: 7 }}>
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                  </svg>
                  Powtórz
                </button>
              ) : null}
            </span>
          </>
        )}
      </div>
      {sub ? (
        <p className="w-mono c-st" style={{ margin: 0, padding: "0 0 14px 23px", fontSize: 12, lineHeight: 1.5, color: "#8C877D" }}>
          <span className="r">{sub.rest}</span>
          <span className="u">{sub.busy}</span>
          <span className="n">{sub.fresh}</span>
        </p>
      ) : null}
      <div className={`a-fold2${!done || open ? "" : " shut"}`}>
        <div>
          <ol style={{ listStyle: "none", margin: 0, padding: "0 0 8px" }}>
            {rules.map((r, i) => {
              const isDone = done || i < step;
              const isNow = !done && i === step;
              return (
                <li key={i} className="a-rule">
                  <span className="w-mono" style={{ display: "flex", alignItems: "center", height: 20, fontSize: 12.5, color: "#8C877D" }}>
                    {isDone ? (
                      <svg className="w-pop" aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#7CCFA4" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    ) : isNow ? (
                      <span className="w-beacon" style={{ marginLeft: 3 }} />
                    ) : (
                      <span>{`0${i + 1}`}</span>
                    )}
                  </span>
                  <span style={{ fontSize: 15, fontWeight: 600, color: isDone || isNow ? "#EFECE5" : "#8C877D" }}>{r.label}</span>
                  <span className="dt2 w-mono" style={{ minWidth: 0, fontSize: 12.5, lineHeight: 1.5, color: "#B5B0A6" }}>
                    {isNow ? r.detail.slice(0, Math.floor(into / 13)) : isDone ? r.detail : ""}
                    {isNow ? <span className="a-cur" aria-hidden="true" /> : null}
                  </span>
                  <span className="tm w-mono" style={{ fontSize: 12, textAlign: "right", whiteSpace: "nowrap", color: "#8C877D" }}>
                    {isDone ? `${(r.ms / 1000).toFixed(1).replace(".", ",")} s` : ""}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}

/** Which rule the clock is in, and how far into it: the marks on the sheet follow the first, the typing the second */
export function stepAt(t: number): [step: number, into: number] {
  let acc = 0;
  for (let i = 0; i < RULE_MS.length; i++) {
    if (t < acc + RULE_MS[i]) return [i, t - acc];
    acc += RULE_MS[i];
  }
  return [RULE_MS.length, 0];
}
