import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { PATHS } from "@/ui/Shell";

import { loosenLine, searchFacts } from "./data";

/**
 * What is searched for, behind one button beside the title (the owner, 2026-12-01, of five drawn heads of the list: "B mi się
 * podoba"). The requirements are set seldom and the offers are looked at all the time, so the list keeps the room: the button
 * says how many requirements are set, and opens a small sheet with them, what loosening the tightest would bring, and the way
 * to change them. It closes on Escape, on a click outside, and when the focus leaves it.
 */
export function Wants() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const facts = searchFacts();
  const loose = loosenLine();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div className={`o-want${open ? " open" : ""}`} ref={box}>
      <button type="button" className="o-wantb w-f" aria-expanded={open} aria-controls="o-wantp" aria-label={`Wymagania, ustawionych: ${facts.length}`} title="Wymagania" onClick={() => setOpen(!open)}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6h9 M17 6h3 M13 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M4 12h3 M11 12h9 M7 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M4 18h10 M18 18h2 M14 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z" />
        </svg>
        <span className="n">{facts.length}</span>
      </button>
      <div className="o-wantp" id="o-wantp" role="group" aria-label="Twoje wymagania">
        <dl>
          {facts.map((f) => (
            <div key={f.k}>
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
        <div className="f">
          {loose ? (
            <span>
              bez wymagania <b>{loose.what}</b>: <b>{loose.more}</b>
            </span>
          ) : (
            <span />
          )}
          <Link to={PATHS.myRequirements} className="w-f" tabIndex={open ? 0 : -1}>
            Zmień wymagania
          </Link>
        </div>
      </div>
    </div>
  );
}
