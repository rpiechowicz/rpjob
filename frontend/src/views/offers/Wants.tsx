import { Fragment } from "react";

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
 * What is searched for: the saved requirements, read only, with what loosening the tightest would bring. It is one tab of the
 * filters' panel (the owner, 2026-12-03: "wymagania to co innego, może jako osobny case w filtrach"); the way to change
 * them is the pencil in the panel's head.
 */
export function Requirements() {
  const facts = searchFacts();
  const loose = loosenLine();
  return (
    <>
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
    </>
  );
}
