/**
 * What lets the gate and Welcome read as one place (the owner, 2026-12-01: "załącza się nowy widok, przełącza się bez
 * potrzeby, a praktycznie to samo"). Both show the same title over the same background, with a sheet in the same spot;
 * going from one to the other must leave all of that where it is and change only what differs.
 */

import { useEffect, useState } from "react";

/** The page's clock: everything that runs without end is placed on it, so a view that mounts later joins in step */
const BORN = performance.now();

function age(): number {
  return performance.now() - BORN;
}

/** A delay that puts an endless animation where it would be had it run since the page opened */
export function sinceLoad(): string {
  return `${-Math.round(age())}ms`;
}

/** Which of `count` things is showing when each stays `ms`: the same answer in every view, at any moment */
export function useTurn(count: number, ms: number): number {
  const now = () => Math.floor(age() / ms) % count;
  const [at, setAt] = useState(now);
  useEffect(() => {
    let wait = 0;
    const next = () => {
      setAt(Math.floor(age() / ms) % count);
      wait = window.setTimeout(next, ms - (age() % ms) + 4);
    };
    wait = window.setTimeout(next, ms - (age() % ms) + 4);
    return () => window.clearTimeout(wait);
  }, [count, ms]);
  return at;
}

let left = 0;

/** Said by the gate as it lets a new person through to Welcome */
export function leaveGate(): void {
  left = performance.now();
}

/** True, once, for the Welcome that opens right after: it carries on from the gate instead of making an entrance */
export function arrivedFromGate(): boolean {
  const yes = left > 0 && performance.now() - left < 2000;
  left = 0;
  return yes;
}

// The sheet of the gate and of Welcome: 272 px wide beside its notes; on a phone, where it stands alone, it takes the width there is
const SHEET_W = 272;
const SHEET_MAX = 340;
const PHONE = 560;
const SIDE = 20;

function sheetWidth(): number {
  return window.innerWidth <= PHONE ? Math.max(SHEET_W, Math.min(SHEET_MAX, window.innerWidth - 2 * SIDE)) : SHEET_W;
}

export function useSheetWidth(): number {
  const [width, setWidth] = useState(sheetWidth);
  useEffect(() => {
    const measure = () => setWidth(sheetWidth());
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return width;
}

/** The shapes of a sheet this wide (385 px tall): its outline with the folded corner, the fold's inner edge, and the same two filled, for the paper */
export function sheetShape(w: number) {
  // One rounded pane of glass, as every container of the app (the owner, 2026-12-03: "dopracuj te widoki do aktualnego
  // designu na ofertach"): the sheet lost its folded corner, so the fold's paths are empty
  const r = 14;
  return {
    outline: `M${r + 0.5}.5H${w - r - 0.5}a${r} ${r} 0 0 1 ${r} ${r}V${384.5 - r}a${r} ${r} 0 0 1-${r} ${r}H${r + 0.5}a${r} ${r} 0 0 1-${r}-${r}V${r + 0.5}a${r} ${r} 0 0 1 ${r}-${r}Z`,
    fold: "",
    paper: `inset(0 round ${r}px)`,
    paperFold: "",
  };
}
