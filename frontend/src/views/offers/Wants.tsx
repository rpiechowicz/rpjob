import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { PATHS } from "@/ui/Shell";

import { loosenLine, type SearchFact, searchFacts } from "./data";

// A small icon for each requirement (24 px grid, drawn with a stroke), quiet like the sheet's facts
const ICON: Record<SearchFact["id"], string> = {
  tech: "m8 6-6 6 6 6 M16 6l6 6-6 6",
  role: "M4 8h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  level: "M5 20v-5 M12 20V10 M19 20V4",
  where: "M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  pay: "M3 7h18a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z M12 15a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  contract: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z M14 3v5h5 M9 13h6 M9 17h4",
  excluded: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M5.7 5.7l12.6 12.6",
};

/**
 * What is searched for, behind one button beside the title (the owner, 2026-12-01, of five drawn heads of the list: "B mi się
 * podoba"). The requirements are set seldom and the offers are looked at all the time, so the list keeps the room: the button
 * says how many requirements are set, and opens a small sheet with them and what loosening the tightest would bring; the way
 * to change them is the pencil in its corner (the owner, 2026-12-01: "może daj ikonę w prawym górnym rogu"; of a first, colourful
 * try: "zrób to minimalistyczne, zgodne z resztą aplikacji"). It closes on Escape and on a click outside.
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
        <div className="h">
          <span className="t w-mono">WYMAGANIA</span>
          <span className="ln" aria-hidden="true" />
          <Link to={PATHS.myRequirements} className="ed w-f" aria-label="Zmień wymagania" title="Zmień wymagania" tabIndex={open ? 0 : -1}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </Link>
        </div>
        <dl>
          {facts.map((f) => (
            <div key={f.id} className={f.id}>
              <dt>
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={ICON[f.id]} />
                </svg>
                {f.k}
              </dt>
              <dd>
                {f.list ? (
                  <span className="tl">
                    {f.list.map((name, i) => (
                      <Fragment key={name}>
                        {i ? <em>{f.all ? " i " : " lub "}</em> : null}
                        <b>{name}</b>
                      </Fragment>
                    ))}
                  </span>
                ) : (
                  f.v
                )}
              </dd>
            </div>
          ))}
        </dl>
        {loose ? (
          <p className="hint">
            bez wymagania <b>{loose.what}</b>: <b className="m">{loose.more}</b>
          </p>
        ) : null}
      </div>
    </div>
  );
}
