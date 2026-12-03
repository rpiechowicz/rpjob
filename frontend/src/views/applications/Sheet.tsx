import { num, plural, portalOf } from "@/ui/format";

import { type Application, type Closed, QUIET_DAYS } from "./data";
import { ago, day, groupOf, OUT, STAGES, waited } from "./model";

type Props = {
  /** The application on the sheet; none before any CV was sent */
  app: Application | null;
  /** Its place in the list of the tab (-1 when it has just left that list) and the list's length */
  at: number;
  count: number;
  /** True when nothing was sent yet at all */
  none: boolean;
  /** The old page is leaving */
  out: boolean;
  /** Counts the pages shown, and the changes of stage: their parity picks the keyframes, so the animation runs again */
  swap: number;
  upSeq: number;
  sinRef: React.Ref<HTMLDivElement>;
  onTerm: (v: string) => void;
  onNote: (v: string) => void;
  onClose: (how: Closed) => void;
  /** On a desktop, the bar over the page: the way to the neighbours and the next stage (a phone has the foot) */
  bar?: React.ReactNode;
};

/** The sheet: the record of one application. Its stage, what comes next, the history, a private note, the advert */
export function Sheet({ app, at, count, none, out, swap, upSeq, sinRef, onTerm, onNote, onClose, bar }: Props) {
  return (
    <article className="a-sheet" aria-label="Otwarta aplikacja">
      <span className="a-fold" aria-hidden="true" />
      {bar}
      <div className="a-sin" ref={sinRef}>
        {/* Where it is in the list: on a desktop the bar over the sheet says it already, as the offers' one does */}
        <div className="ap-kick" style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span className="w-mono" style={{ fontSize: 12, lineHeight: "12px", letterSpacing: "0.06em", color: "#8C877D" }}>APLIKACJA</span>
          <span className="w-mono" style={{ minWidth: 0, fontSize: 12, lineHeight: "16px", color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {app ? `${at >= 0 ? `${at + 1} z ${count} · ` : ""}${portalOf(app.offer.u)}` : none ? "jeszcze żadnej" : ""}
          </span>
        </div>
        <span className="ap-kick" style={{ display: "block", height: 1, marginTop: 14, background: "#3A3731" }} />

        {app ? (
          <Record app={app} out={out} swap={swap} upSeq={upSeq} onTerm={onTerm} onNote={onNote} onClose={onClose} />
        ) : (
          <p style={{ margin: "22px 0 6px", fontSize: 15, lineHeight: 1.55, color: "#8C877D", textWrap: "pretty" }}>
            Kartka pierwszej aplikacji pojawi się tutaj: etap, co dalej, historia i Twoja notatka.
          </p>
        )}
      </div>
    </article>
  );
}

type RecordProps = Pick<Props, "out" | "swap" | "upSeq" | "onTerm" | "onNote" | "onClose"> & { app: Application };

function Record({ app, out, swap, upSeq, onTerm, onNote, onClose }: RecordProps) {
  const o = app.offer;
  const g = groupOf(app);
  const days = waited(app);
  const end = app.closed ? OUT[app.closed] : null;
  const closedDay = day(app.dc ?? 0);

  const stageNote = end ? `zamknięta ${closedDay}` : app.reach ? `od ${day(app.d[app.reach])}` : `od ${ago(days).replace(" temu", "")}`;
  const next = end ? end[1] : g === "offer" ? "Odpowiedz na ofertę" : g === "talk" ? app.next || "Rozmowa" : g === "quiet" ? `Cisza od ${days} dni` : "Czekasz na odpowiedź";
  const nextFg = g === "quiet" ? "#F6C08A" : end ? "#B5B0A6" : "#EFECE5";
  const when = end
    ? `Zamknięta ${closedDay}. Kartka zostaje w zakładce Zamknięte.`
    : g === "offer"
      ? app.when || "Ustal z firmą, do kiedy masz odpowiedzieć."
      : g === "talk"
        ? app.term
          ? "Termin możesz poprawić niżej."
          : "Wpisz termin, a pokażemy go na liście."
        : g === "quiet"
          ? `CV poszło ${day(app.d[0])}. Przypomnij się mailem albo zamknij aplikację.`
          : `CV poszło ${ago(days)}. Po ${QUIET_DAYS} dniach ciszy damy znać.`;
  const closers: { n: string; how: Closed }[] =
    g === "offer"
      ? [{ n: "Odrzucam ofertę", how: "declined" }]
      : [
          { n: "Przyszła odmowa", how: "rejected" },
          { n: "Rezygnuję", how: "withdrawn" },
        ];
  const upAnim = !upSeq ? "none" : upSeq % 2 ? "pUpA" : "pUpB";

  return (
    <div className={`o-doc${out ? " out" : ""}`} style={{ animationName: !swap ? "none" : swap % 2 ? "oDocA" : "oDocB" }}>
      {/* The same head an offer's sheet has (the owner, 2026-12-03: "tu tak samo musi być ułożone jak na ofertach"): the
          score before the title, the pay at the right with its terms under it */}
      <div className="of-head">
        <span className="o-tag" role="img" aria-label={`Dopasowanie ${num(o.s)} na 10`}>
          {num(o.s)}
        </span>
        <div style={{ minWidth: 0 }}>
          <h2 className="o-title">{o.t}</h2>
          <p style={{ margin: "5px 0 0", fontSize: 14, lineHeight: 1.45, color: "#B5B0A6" }}>{[o.c, o.sz].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="of-pay">
          <div>
            {o.pay ? (
              <>
                <span className="o-amt">{o.pay.full}</span>
                <span className="d">{o.pay.terms}</span>
              </>
            ) : (
              <span className="d">Bez podanej stawki</span>
            )}
          </div>
        </div>
      </div>

      {/* Two columns once the sheet is wide (variant F): the stages, what comes next and the note; beside them the history and the advert */}
      <div className="of-wide ap">
        <div className="of-main">
      <div className="o-sec">
        <span className="tx w-mono">Etap</span>
        <span className="ln" aria-hidden="true" />
        <span className="mt w-mono">{stageNote}</span>
      </div>
      <ol className="p-track" aria-label="Etapy aplikacji">
        {STAGES.map((name, i) => {
          const reached = i <= app.reach;
          const on = !end && i === app.reach;
          return (
            <li key={name} className={`p-step ${on ? "on" : reached ? "done" : ""}${end && reached ? " off" : ""}`} aria-current={on ? "step" : "false"}>
              <span className="r" aria-hidden="true">
                <span className="f" />
              </span>
              <span className="nm">
                {name}
                {on ? <span className="w-beacon" aria-hidden="true" /> : null}
              </span>
              <span className="w-mono" style={{ fontSize: 12, lineHeight: 1.5 }}>
                {reached ? day(app.d[i]) : "–"}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="o-sec">
        <span className="tx w-mono">Co dalej</span>
        <span className="ln" aria-hidden="true" />
      </div>
      <div className="p-up" style={{ animationName: upAnim }}>
        <p style={{ margin: "12px 0 0", fontSize: 17, lineHeight: 1.35, fontWeight: 600, letterSpacing: "-0.01em", color: nextFg }}>{next}</p>
        <p style={{ margin: "3px 0 0", fontSize: 14, lineHeight: 1.5, color: "#B5B0A6", textWrap: "pretty" }}>{when}</p>
      </div>
      {!end && g === "talk" ? (
        <div style={{ display: "grid", gridTemplateColumns: "58px minmax(0, 1fr)", alignItems: "center", columnGap: 12, marginTop: 12 }}>
          <label htmlFor="p-term" style={{ fontSize: 13, color: "#8C877D" }}>
            Termin
          </label>
          <input id="p-term" className="p-in" type="text" autoComplete="off" placeholder="np. wt. 1 gru, 11:00" value={app.term || ""} onChange={(e) => onTerm(e.target.value)} />
        </div>
      ) : null}
      {!end ? (
        <div className="ap-closers" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0 6px", marginTop: 8 }}>
          <span style={{ fontSize: 13, color: "#8C877D", marginRight: 6 }}>{g === "offer" ? "Nie bierzesz jej?" : "Nie wyszło?"}</span>
          {closers.map((k) => (
            <button
              key={k.how}
              type="button"
              className="a-lnk w-f"
              onClick={() => onClose(k.how)}
              style={{ minHeight: 44, padding: "0 6px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
            >
              {k.n}
            </button>
          ))}
        </div>
      ) : null}

      <div className="o-sec">
        <span className="tx w-mono">Notatka</span>
        <span className="ln" aria-hidden="true" />
        <span className="mt w-mono">tylko dla Ciebie</span>
      </div>
      <textarea className="p-note" aria-label="Notatka do tej aplikacji" placeholder="Rekruter, ustalenia, pytania na rozmowę…" value={app.note || ""} onChange={(e) => onNote(e.target.value)} />

        </div>
        <aside className="of-side">
      <div className="o-sec">
        <span className="tx w-mono">Historia</span>
        <span className="ln" aria-hidden="true" />
        <span className="mt w-mono">{`${app.ev.length} ${plural(app.ev.length, ["wpis", "wpisy", "wpisów"])}`}</span>
      </div>
      <ol style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
        {app.ev.map((e, i) => (
          // Keyed from the oldest, so a new line on top is a new element and comes up; after an undo the line that is on top again does too
          <li key={app.ev.length - i} className="p-ev" style={{ animationName: i === 0 ? upAnim : "none" }}>
            <span className="w-mono" style={{ fontSize: 12, color: "#8C877D", whiteSpace: "nowrap" }}>
              {day(e[0])}
            </span>
            <span style={{ minWidth: 0 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: i === 0 ? "#EFECE5" : "#B5B0A6" }}>{e[1]}</span>
              {e[2] ? <span style={{ display: "block", marginTop: 1, fontSize: 13, lineHeight: 1.5, color: "#B5B0A6" }}>{e[2]}</span> : null}
            </span>
          </li>
        ))}
      </ol>

      <div className="o-sec">
        <span className="tx w-mono">Ogłoszenie</span>
        <span className="ln" aria-hidden="true" />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "2px 16px", marginTop: 4 }}>
        <span style={{ fontSize: 14, lineHeight: 1.5, color: "#B5B0A6" }}>{`Dopasowanie ${num(o.s)} · ${o.mode} · ${o.lv}`}</span>
        <a href={o.u} target="_blank" rel="noopener" className="a-lnk w-f" style={{ display: "inline-flex", alignItems: "center", gap: 7, minHeight: 44, borderRadius: 8, fontSize: 14, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
          {`Otwórz w ${portalOf(o.u)}`}
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 17 17 7" />
            <path d="M8 7h9v9" />
          </svg>
        </a>
      </div>
        </aside>
      </div>
    </div>
  );
}
