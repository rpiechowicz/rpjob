import { useEffect, useRef, useState } from "react";

import { Tick } from "@/ui/Shell";

import { STEPS } from "./data";

const STEP: React.CSSProperties = { position: "relative", display: "flex", flexDirection: "column", gap: 8, paddingTop: 18 };
const NUM: React.CSSProperties = { display: "flex", alignItems: "center", gap: 12, minHeight: 18, fontSize: 12.5, lineHeight: "18px" };
const TITLE: React.CSSProperties = { margin: 0, fontSize: 17, lineHeight: 1.3, fontWeight: 600, letterSpacing: "-0.01em" };
const TEXT: React.CSSProperties = { margin: 0, fontSize: 14.5, lineHeight: 1.55, textWrap: "pretty" };
const FLAG: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 9, color: "#93A5FF" };

/** True once the steps came into view; never before the title has had its second, and never later than eight seconds in */
function useDrawn(ref: React.RefObject<HTMLElement | null>): boolean {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const born = Date.now();
    let wait = 0;
    const show = () => {
      wait = window.setTimeout(() => setDrawn(true), Math.max(0, 1000 - (Date.now() - born)));
    };
    const el = ref.current;
    if (typeof IntersectionObserver === "undefined" || !el) {
      show();
      return () => window.clearTimeout(wait);
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        show();
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    // Never left hidden: if the steps were not reached by then, they are simply there
    const late = window.setTimeout(() => setDrawn(true), 8000);
    return () => {
      io.disconnect();
      window.clearTimeout(wait);
      window.clearTimeout(late);
    };
  }, [ref]);
  return drawn;
}

/** The four steps to the first offers. Their rules are drawn one after another; once the CV is in, the beacon moves on to step 02 */
export function Steps({ cvIn }: { cvIn: boolean }) {
  const ref = useRef<HTMLOListElement>(null);
  const drawn = useDrawn(ref);
  return (
    <ol className={`w-steps arm${drawn ? " in" : ""}`} ref={ref} aria-label="Cztery kroki do pierwszych ofert" style={{ listStyle: "none", margin: "88px 0 0", padding: 0 }}>
      {STEPS.map((step, i) => {
        const here = i === 0;
        const next = i === 1 && cvIn;
        const lit = here || next;
        return (
          <li key={step.n} className={`w-step${here ? " on" : next ? " next" : ""}`} aria-current={here ? "step" : undefined} style={STEP}>
            <span className="w-sr2" aria-hidden="true">
              <span className="w-sf" />
            </span>
            <span className="w-st w-mono" style={{ ...NUM, color: lit ? "#EFECE5" : "#8C877D" }}>
              {i < 2 ? <span>{step.n}</span> : step.n}
              {here && !cvIn ? (
                <span style={FLAG}>
                  <span className="w-beacon" aria-hidden="true" />
                  jesteś tutaj
                </span>
              ) : null}
              {here && cvIn ? (
                <span className="w-pop" style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#7CCFA4" }}>
                  <Tick size={13} />
                  CV wgrane
                </span>
              ) : null}
              {next ? (
                <span className="w-pop" style={{ ...FLAG, animationDelay: "100ms" }}>
                  <span className="w-beacon" aria-hidden="true" />
                  następny krok
                </span>
              ) : null}
            </span>
            <h2 className="w-st b" style={{ ...TITLE, color: lit ? "#EFECE5" : "#B5B0A6" }}>
              {step.title}
            </h2>
            <p className="w-st c" style={{ ...TEXT, color: lit ? "#B5B0A6" : "#8C877D" }}>
              {step.text}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
