import { useEffect, useRef, useState } from "react";

import { fmt } from "@/ui/format";

import { SEC_SHORT, type SecId } from "./sections";

// The colour of each section's dot: the same as its rows' badges
export const DOT: Record<SecId, string> = { new: "#3FA877", saved: "#9B7BFF", sent: "#E9E4D8", exp: "#F0A35E", rest: "#8C877D", gone: "#57534A" };

type Props = {
  /** The one section shown, or "" for the whole list */
  only: SecId | "";
  /** Every section with how many offers it holds now */
  secs: { id: SecId; n: number }[];
  onOnly: (id: SecId | "") => void;
};

/**
 * Which part of the list is shown, picked in the field itself from a menu like the order's (the owner, 2026-12-03, of six drawn
 * ways: "zróbmy E, ale tu pokazuj tylko kolor i ilość"). The button says it with the section's colour and its count alone;
 * the names are in the menu. With the whole list shown the dot is the app's blue.
 */
export function Only({ only, secs, onOnly }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // The rejected ones are always in the menu (the owner: "brakuje odrzuconych jeszcze"), the others when they hold something
  const have = secs.filter((s) => s.n || s.id === only || s.id === "gone");
  const total = secs.reduce((n, s) => n + (s.id === "gone" ? 0 : s.n), 0);
  const cur = secs.find((s) => s.id === only);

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

  const pick = (id: SecId | "") => {
    onOnly(id);
    setOpen(false);
    btn.current?.focus();
  };
  const label = cur ? `Pokazane: ${SEC_SHORT[cur.id]}, ${cur.n}` : `Pokazane: wszystkie, ${total}`;

  return (
    <div className={`o-sort of-only${open ? " open" : ""}`} ref={box}>
      <button type="button" className={`o-wantb o-sortb of-onlyb w-f${cur ? " on" : ""}`} ref={btn} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
        {/* One dot only (the owner, 2026-12-03: "pokazuj tylko 1 kropkę aktywną"): the shown section's colour, or the app's blue for the whole list */}
        <span className="d one" aria-hidden="true" style={{ "--c": cur ? DOT[cur.id] : "#6F86FF" } as React.CSSProperties} />
        <span className="c">{fmt(cur ? cur.n : total)}</span>
      </button>
      <div className="o-sortm" role="menu" aria-label="Która część listy">
        <div className="h">
          <span className="t w-mono">POKAŻ</span>
          <span className="ln" aria-hidden="true" />
        </div>
        <button type="button" role="menuitemradio" aria-checked={!cur} tabIndex={open ? 0 : -1} className="w-f" onClick={() => pick("")}>
          <span className="d all" aria-hidden="true" />
          <span>Wszystkie</span>
          <span className="k w-mono">{fmt(total)}</span>
        </button>
        {have.map((s) => (
          <button key={s.id} type="button" role="menuitemradio" aria-checked={only === s.id} tabIndex={open ? 0 : -1} className="w-f" onClick={() => pick(s.id)}>
            <span className="d" aria-hidden="true" style={{ "--c": DOT[s.id] } as React.CSSProperties} />
            <span>{SEC_SHORT[s.id]}</span>
            <span className="k w-mono">{fmt(s.n)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
