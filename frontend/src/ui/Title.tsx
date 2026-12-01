import { useLayoutEffect, useRef, useState } from "react";

import { NBSP } from "@/ui/format";

const STAGGER = 18;

type Roll = { text: string; prev: string; seq: number };

/** Remembers the text before the current one, and counts the changes (their parity picks the keyframes, so the animation runs again) */
function useRoll(text: string): Roll {
  const [roll, setRoll] = useState<Roll>({ text, prev: "", seq: 0 });
  if (roll.text !== text) setRoll({ text, prev: roll.text, seq: roll.seq + 1 });
  return roll;
}

/** The width of what an element holds, kept up to date; `live` turns on once it was measured, so the first paint does not animate */
function useWidth<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  const [live, setLive] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setW(el.offsetWidth + 1);
    fit();
    void document.fonts?.ready.then(fit);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setLive(true)));
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [dep]);
  return { ref, w, live };
}

function Letters({ text, anim }: { text: string; anim: string }) {
  let n = 0;
  return (
    <>
      {Array.from(text).map((ch, i) => {
        const gap = ch === " " || ch === NBSP;
        return (
          <span key={i} className="w-rc" style={{ animationName: anim, animationDelay: `${gap ? 0 : n++ * STAGGER}ms` }}>
            {gap ? NBSP : ch}
          </span>
        );
      })}
    </>
  );
}

/**
 * The title's pill (Rotating Text): the one loud thing on a screen. A new text rolls in letter by letter from below
 * while the old one leaves upwards, and the pill's width follows with a spring.
 * `hold` keeps the pill at least that wide (the widest text shown while texts cycle), so the line does not jump.
 * `announce={false}` for a pill that rotates on its own: a screen reader should not hear every turn.
 */
export function Pill({ text, hold = 0, announce = true }: { text: string; hold?: number; announce?: boolean }) {
  const roll = useRoll(text);
  const { ref, w, live } = useWidth<HTMLSpanElement>(roll.text);
  const odd = roll.seq % 2 === 1;
  const still = !roll.prev;
  return (
    <span className={`w-rt${live ? " live" : ""}`} style={{ width: w ? Math.max(w, hold) : "auto" }}>
      <span className="w-sr" aria-live={announce ? "polite" : undefined}>
        {roll.text}
      </span>
      <span className="w-rout" aria-hidden="true" key={`o${roll.seq}`}>
        {still ? null : <Letters text={roll.prev} anim={odd ? "wOutB" : "wOutA"} />}
      </span>
      <span className="w-rin" aria-hidden="true" ref={ref} key={`i${roll.seq}`}>
        <Letters text={roll.text} anim={still ? "none" : odd ? "wInB" : "wInA"} />
      </span>
    </span>
  );
}

/** The words before the pill. When they change, the old ones blur away downwards, the new ones drop in, and the width follows */
export function Lead({ text }: { text: string }) {
  const roll = useRoll(text);
  const { ref, w, live } = useWidth<HTMLSpanElement>(roll.text);
  const odd = roll.seq % 2 === 1;
  return (
    <span className={`s-lead${live ? " live" : ""}`} style={{ width: w || "auto" }}>
      {roll.prev ? (
        <span className="s-lead-out" aria-hidden="true" key={`o${roll.seq}`} style={{ animationName: odd ? "sLeadB" : "sLeadA" }}>
          {roll.prev}
        </span>
      ) : null}
      <span className="s-lead-in" ref={ref} key={`i${roll.seq}`} style={{ animationName: odd ? "wBlurB" : "wBlur" }}>
        {roll.text}
      </span>
    </span>
  );
}

/** A title of the app's views: changing words, then the pill. Views with fixed words pass them as children instead */
export function Title({ lead, pill, hold, children }: { lead?: string; pill: string; hold?: number; children?: React.ReactNode }) {
  return (
    <h1 className="a-h1">
      {lead !== undefined ? <Lead text={lead} /> : null}
      <span className="w-bl" style={{ animationDelay: "110ms" }}>
        <Pill text={pill} hold={hold} />
      </span>
      {children}
    </h1>
  );
}
