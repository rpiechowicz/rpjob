import { useEffect } from "react";

import { isNarrow, prefersCalm } from "@/ui/format";

/**
 * Keeps the open row of a list in sight. The app's views fit the window, so a list scrolls inside its column:
 * stepping with previous / next could otherwise open a row that sits outside the column's window.
 * Nothing moves when the row is already visible, on the first render, or on one column (there the list is the screen).
 */
export function useRowInView(selected: string | number, selector = ".o-row.now") {
  useEffect(() => {
    if (isNarrow()) return;
    const raf = requestAnimationFrame(() => {
      document.querySelector(selector)?.scrollIntoView({ block: "nearest", behavior: prefersCalm() ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(raf);
  }, [selected, selector]);
}
