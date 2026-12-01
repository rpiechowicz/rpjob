import { useLayoutEffect, useRef, useState } from "react";

import { NBSP } from "@/ui/format";

// A letter starts this long after the one before it (the owner, 2026-12-01: "ciut szybciej")
const STAGGER = 12;

type Roll = { text: string; prev: string; seq: number };

// What the app's title last said, in each of its two parts, and how wide that was: the title of the next view rolls on from
// it, as if it were one title, and its width grows or shrinks from there instead of jumping
const said: Record<string, string> = {};
const saidW: Record<string, number> = {};
// However long a text, its letters are all on their way within this
const SPREAD = 220;

/**
 * Remembers the text before the current one, and counts the changes (their parity picks the keyframes, so the animation runs again).
 * With `carry` the text another view's title left in that part is the one before the first.
 */
function useRoll(text: string, carry?: string): Roll {
  const [roll, setRoll] = useState<Roll>(() => {
    const prev = carry && said[carry] !== undefined && said[carry] !== text ? said[carry] : "";
    return { text, prev, seq: prev ? 1 : 0 };
  });
  if (carry) said[carry] = text;
  if (roll.text !== text) setRoll({ text, prev: roll.text, seq: roll.seq + 1 });
  return roll;
}

/** The width of what an element holds, kept up to date; `live` turns on once it was measured, so the first paint does not animate */
function useWidth<T extends HTMLElement>(dep: unknown, from = 0) {
  const ref = useRef<T>(null);
  // Carried on from another view's title: drawn at its width first, then the width follows with the transition
  const [w, setW] = useState(from);
  const [live, setLive] = useState(from > 0);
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
  const step = Math.min(STAGGER, SPREAD / Math.max(1, Array.from(text).length));
  return (
    <>
      {Array.from(text).map((ch, i) => {
        const gap = ch === " " || ch === NBSP;
        return (
          <span key={i} className="w-rc" style={{ animationName: anim, animationDelay: `${gap ? 0 : Math.round(n++ * step)}ms` }}>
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
export function Pill({ text, hold = 0, announce = true, carry }: { text: string; hold?: number; announce?: boolean; carry?: string }) {
  const roll = useRoll(text, carry);
  const [from] = useState(() => (carry && roll.prev ? (saidW[carry] ?? 0) : 0));
  const { ref, w, live } = useWidth<HTMLSpanElement>(roll.text, from);
  if (carry && w) saidW[carry] = Math.max(w, hold);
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
export function Lead({ text, carry }: { text: string; carry?: string }) {
  const roll = useRoll(text, carry);
  const [from] = useState(() => (carry && roll.prev ? (saidW[carry] ?? 0) : 0));
  const { ref, w, live } = useWidth<HTMLSpanElement>(roll.text, from);
  if (carry && w) saidW[carry] = w;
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
  // The first title of a visit makes an entrance; the ones after it carry on from the one before
  const [first] = useState(() => said.pill === undefined);
  // On a desktop the app's title is one line over the left column, beside the sheet. A long one is drawn smaller, so that it
  // ends where its column does (the owner, 2026-12-01, of the CV tab's title running into the sheet: "wgryza się header title")
  const h1 = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = h1.current;
    const hero = el?.parentElement;
    if (!el || !hero) return;
    const fit = () => {
      const parts = Array.from(el.children) as HTMLElement[];
      const frame = getComputedStyle(hero);
      let k = 1;
      let room = 0;
      if (parts.length && frame.position === "absolute" && frame.flexDirection === "row") {
        const last = parts[parts.length - 1];
        const natural = last.offsetLeft + last.offsetWidth - parts[0].offsetLeft;
        const gap = parseFloat(frame.columnGap) || 0;
        room = hero.clientWidth;
        for (const other of Array.from(hero.children) as HTMLElement[]) if (other !== el && other.offsetWidth) room -= other.offsetWidth + gap;
        if (room > 0 && natural > room) k = Math.max(0.5, room / natural);
      }
      // Laid out at its own width and drawn smaller; the negative margin gives back the room the scale took, so nothing in
      // the title is squeezed (a squeezed pill cut its rolling letters off)
      const natural = parts.length ? parts[parts.length - 1].offsetLeft + parts[parts.length - 1].offsetWidth - parts[0].offsetLeft : 0;
      el.style.transform = k < 1 ? `scale(${k})` : "";
      el.style.transformOrigin = k < 1 ? "left center" : "";
      el.style.width = k < 1 ? `${natural}px` : "";
      el.style.marginRight = k < 1 ? `${-natural * (1 - k)}px` : "";
      el.style.flex = k < 1 ? "none" : "";
    };
    fit();
    // The pill's width follows its text, and the window can change: both are measured again
    const watch = new ResizeObserver(fit);
    watch.observe(hero);
    Array.from(el.children).forEach((part) => watch.observe(part));
    return () => watch.disconnect();
  });
  return (
    <h1 className="a-h1" ref={h1}>
      {lead !== undefined ? <Lead text={lead} carry="lead" /> : null}
      <span className={first ? "w-bl" : undefined} style={{ display: "inline-block", animationDelay: "110ms" }}>
        <Pill text={pill} hold={hold} carry="pill" />
      </span>
      {children}
    </h1>
  );
}
