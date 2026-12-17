import { useEffect, useRef, useState } from "react";

import type { Sort } from "./data";

const SORTS: [Sort, string][] = [
  ["match", "dopasowanie"],
  ["pay", "stawka"],
  ["new", "najnowsze"],
];
// The orders' icons: the match (a target), the pay (a note), the newest (a clock)
const SORT_ICON: Record<Sort, string> = {
  match: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M12 12h.01",
  pay: "M3 7h18a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z M12 15a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  new: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2",
};

/** The order of the list: a button that opens its own small menu (the owner, of the system's select: "ładniej select") */
export function Order({ sort, onSort }: { sort: Sort; onSort: (s: Sort) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = Array.from(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []);
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        // Straight from the button no item has the focus yet: down goes to the first, up to the last
        const to = e.key === "ArrowDown" ? i + 1 : i < 0 ? items.length - 1 : i + items.length - 1;
        items[to % items.length]?.focus();
      }
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className={`o-sort${open ? " open" : ""}`} ref={box}>
      {/* A button like the requirements' one beside it (the owner, 2026-12-01: "daj button filtr obok tych filtrów"); a dot on it
          when the order is not the match */}
      <button
        type="button"
        className="o-wantb o-sortb w-f"
        ref={btn}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Kolejność ofert: ${SORTS.find((x) => x[0] === sort)?.[1]}`}
        title={`Kolejność: ${SORTS.find((x) => x[0] === sort)?.[1]}`}
        onClick={() => setOpen(!open)}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 4v16 M3 16l4 4 4-4 M17 20V4 M13 8l4-4 4 4" />
        </svg>
        {sort !== "match" ? <span className="dot" /> : null}
      </button>
      <div className="o-sortm" role="menu" aria-label="Kolejność ofert">
        <div className="h">
          <span className="t w-mono">KOLEJNOŚĆ</span>
          <span className="ln" aria-hidden="true" />
        </div>
        {SORTS.map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="menuitemradio"
            aria-checked={sort === id}
            tabIndex={open ? 0 : -1}
            className="w-f"
            onClick={() => {
              onSort(id);
              setOpen(false);
              btn.current?.focus();
            }}
          >
            <svg className="ic" aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d={SORT_ICON[id]} />
            </svg>
            <span>{name}</span>
            <svg className="ok" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}
