import { Link } from "react-router";

import { fmt } from "@/ui/format";
import { PATHS } from "@/ui/Shell";

import { appliedWord, endsSoon, expiry, fetchTimes, type Marks, offerById, type Offer, score } from "./data";
import type { Token } from "./narrow";
import { DOT } from "./Only";
import { air, appOf, emptyOf, type SecId, sectionName, stageLine } from "./sections";

type Mark = { id: "snt" | "new" | "seen" | "sav" | "exp" | "gone"; word: string };
// Rows after this many come in together: a long list does not trickle in for a second
const STAGGER_ROWS = 10;

/** The marks' icons: one drawing language (24 px grid, a stroke), each mark its colour from offers.css */
function MarkIcon({ id }: { id: Mark["id"] }) {
  const d = {
    snt: "M20 6 9 17l-5-5",
    new: "M12 4v4 M12 16v4 M4 12h4 M16 12h4",
    seen: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
    sav: "M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z",
    exp: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2",
    gone: "M6 6l12 12 M18 6 6 18",
  }[id];
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

function bandColor(s: number): string {
  return s >= 8 ? "#93A5FF" : s >= 7 ? "#C9D1FF" : "#B5B0A6";
}

export type QueueFoot = { kind: "progress"; seen: number; n: number } | { kind: "undo"; title: string; seq: number } | { kind: "thanks"; company: string };

type Props = {
  /** The order and the filters, beside the field on a desktop (the owner, 2026-12-03: "daj przy search… przesuń to tam") */
  tools: React.ReactNode;
  typed: string;
  onTyped: (v: string) => void;
  fieldRef: React.Ref<HTMLInputElement>;
  /** How the typed words were understood, or (none typed) words to try with what each would leave */
  toks: Token[];
  /** Offers without the words, when some are typed */
  total: number;
  narrowedNow: boolean;
  /** The one section shown, or "" for the whole list */
  only: SecId | "";
  /** The sections, each with its offers in order */
  secs: { id: SecId; ids: number[] }[];
  fold: Partial<Record<SecId, boolean>>;
  onFold: (id: SecId) => void;
  onReadAll: () => void;
  back: boolean;
  /** The offers still new to the person (their rows carry the green badge until opened) */
  fresh: Record<number, true>;
  marks: Marks;
  sel: number;
  leaving: number;
  /** Counts the times the list was laid out again: its parity picks the keyframes, so the rows spring in again */
  listSeq: number;
  markY: number;
  markH: number;
  notify: boolean;
  onNotify: () => void;
  onPick: (id: number) => void;
  onUndo: () => void;
  foot: QueueFoot;
  scrollRef: React.Ref<HTMLDivElement>;
  rowRef: (id: number, el: HTMLButtonElement | null) => void;
};

/**
 * The list as a queue: one field that narrows it by plain words, then the sections, then how much of it was looked at.
 * Compact rows, every text on one line (the owner: "ściskaj do 1 linijki wszystkie opisy na liście").
 */
export function Queue(p: Props) {
  const times = fetchTimes();
  let i = 0;
  const row = (o: Offer) => {
    const on = o.id === p.sel;
    const m = p.marks;
    const sent = !!m.sent[o.id];
    // Where the person stands with the offer, as one badge on its score: rejected > applied > saved > new > ending soon > looked at
    const stand: Mark | null = m.gone[o.id]
      ? { id: "gone", word: "odrzucona" }
      : sent
        ? { id: "snt", word: appliedWord(o.id) || "aplikowano" }
        : m.saved[o.id]
          ? { id: "sav", word: "zapisana" }
          : p.fresh[o.id] && !m.seen[o.id] && !on
            ? { id: "new", word: "nowa" }
            : endsSoon(o)
              ? { id: "exp", word: expiry(o.left) }
              : m.seen[o.id] || on
                ? { id: "seen", word: "widziana" }
                : null;
    const app = sent ? appOf(o.id) : undefined;
    const stage = app ? stageLine(app) : null;
    const pay = o.pay[0];
    const at = i++;
    return (
      <li key={o.id} className={`o-li${p.leaving === o.id ? " bye" : ""}`}>
        <div>
          <button
            type="button"
            className={`o-row cp w-f${on ? " now" : m.seen[o.id] ? " seen" : ""}`}
            aria-pressed={on}
            aria-label={`Ocena ${score(o.s)}. ${o.t}, ${o.c}${stand ? `. ${stand.word}` : ""}`}
            onClick={() => p.onPick(o.id)}
            ref={(el) => p.rowRef(o.id, el)}
            style={{ animationName: p.listSeq % 2 ? "oInB" : "oInA", animationDelay: `${Math.min(at, STAGGER_ROWS) * 24}ms` }}
          >
            <span className={`sc${stand && stand.id !== "seen" ? ` ${stand.id}` : ""}`} aria-hidden="true" style={{ "--c": bandColor(o.s) } as React.CSSProperties}>
              {score(o.s)}
              {stand ? (
                <i key={stand.id} className={`bd ${stand.id}`} title={stand.word}>
                  <MarkIcon id={stand.id} />
                </i>
              ) : null}
            </span>
            <span style={{ display: "block", minWidth: 0 }}>
              <span className="tt">{o.t}</span>
              <span className="me">
                <b>{o.c}</b>
                {" · "}
                {stage ? <span className={`st${stage.closed ? " x" : ""}`}>{stage.text}</span> : o.mode === "zdalnie" ? "zdalnie" : o.mode + (o.place ? `, ${o.place}` : "")}
              </span>
            </span>
            <span className="pr">
              {pay || !o.est ? (
                <>
                  <span className="am">{pay ? air(pay[3]) : ""}</span>
                  <span className="un w-mono">{pay ? pay[4] : ""}</span>
                </>
              ) : (
                <>
                  <span className="am est" title={`Szacunek ${o.est[2]}`}>
                    {air(o.est[3].replace(/^~/, "≈ "))}
                  </span>
                  <span className="un w-mono">{`zł ${o.est[4].endsWith("UoP") ? "brutto" : "netto"} · ${o.est[4].replace(/^szacunek · /, "")}`}</span>
                </>
              )}
            </span>
          </button>
        </div>
      </li>
    );
  };

  return (
    <section className="o-list of-q" aria-label="Lista ofert">
      <div className="of-top">
      <label className="of-field">
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z M21 21l-4.3-4.3" />
        </svg>
        <input
          ref={p.fieldRef}
          type="text"
          value={p.typed}
          onChange={(e) => p.onTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" || e.key === "Enter" || e.key === "ArrowDown") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          autoComplete="off"
          spellCheck={false}
          placeholder="Zawęź: react, 25k…"
          aria-label="Zawęź listę zwykłymi słowami"
        />
        {p.typed.trim() ? (
          <button type="button" className="x w-f" aria-label="Wyczyść pole" onClick={() => p.onTyped("")}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M18 6 6 18 M6 6l12 12" />
            </svg>
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </label>
        <div className="o-tools2 of-tools">{p.tools}</div>
      </div>
      <div className={`of-under${p.toks.length ? "" : " off"}`} aria-live="polite">
        {p.toks.length ? (
          <>
            <span className="lb">Rozumiem:</span>
            {p.toks.map(([k, v], j) => (
              <span key={`${k}${v}`} className="of-tkn">
                <span>{k}</span>
                <b>{v}</b>
                <button
                  type="button"
                  className="w-f"
                  aria-label={`Usuń: ${v}`}
                  onClick={() =>
                    p.onTyped(
                      p.toks
                        .filter((_, n) => n !== j)
                        .map((t) => t[2])
                        .join(" "),
                    )
                  }
                >
                  <svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                    <path d="M18 6 6 18 M6 6l12 12" />
                  </svg>
                </button>
              </span>
            ))}
            {p.narrowedNow ? <span className="tot w-mono">{`z ${fmt(p.total)}`}</span> : null}
          </>
        ) : null}
      </div>

      <div className="of-scroll" ref={p.scrollRef}>
        <span className="o-mark" aria-hidden="true" style={{ transform: `translateY(${p.markY}px)`, height: p.markH, opacity: p.markH ? 1 : 0 }} />
        {/* A section with nothing in it is not shown (the owner: "jak nie ma, to nie pokazuj"); with no offer at all, one line says why */}
        {p.secs.every((s) => !s.ids.length) ? <p className="of-none">{emptyOf(p.narrowedNow, p.only)}</p> : null}
        {p.secs.filter((s) => s.ids.length).map((s) => {
          const folded = !!p.fold[s.id];
          const [name, more] = sectionName(s.id, p.back);
          return (
            <div key={s.id} className="of-sec" data-sec={s.id}>
              <div className={`of-sh${folded ? " fold" : ""}`}>
                <button type="button" className="of-sht w-f" aria-expanded={!folded} onClick={() => p.onFold(s.id)}>
                  <span className="d" aria-hidden="true" style={{ background: DOT[s.id] }} />
                  <span className="tx w-mono">
                    {name}
                    {more ? <span className="lg">{more}</span> : null}
                  </span>
                  <span className="k w-mono">{s.ids.length}</span>
                  <span className="ln" aria-hidden="true" />
                </button>
                {s.id === "new" && s.ids.length ? (
                  <button type="button" className="ac w-f" onClick={p.onReadAll}>
                    oznacz jako przejrzane
                  </button>
                ) : null}
                <button type="button" className="cv w-f" aria-label={folded ? "Rozwiń sekcję" : "Zwiń sekcję"} aria-expanded={!folded} onClick={() => p.onFold(s.id)}>
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>
              <div className={`of-sb${folded ? " fold" : ""}`}>
                <div>
                  <ol className="of-rows">{s.ids.map((id) => offerById(id)).filter((o): o is Offer => !!o).map(row)}</ol>
                </div>
              </div>
            </div>
          );
        })}
        {/* When the portals were read, and the mail about new ones (the owner, of a plain sentence and a big switch: "zrób to ładniej") */}
        <div className="of-end">
          {times ? (
            <span className="when">
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 11a8 8 0 0 0-14.9-4 M4 4v4h4 M4 13a8 8 0 0 0 14.9 4 M20 20v-4h-4" />
              </svg>
              <span>
                <b>{times.last ? `Sprawdzone ${times.last}` : "Jeszcze nie sprawdzone"}</b>
                <span className="w-mono">{`następne o ${times.next}`}</span>
              </span>
            </span>
          ) : (
            <span />
          )}
          <button type="button" role="switch" className="mail w-f" aria-checked={p.notify} aria-label="Mail, gdy dojdzie pasująca oferta" onClick={p.onNotify}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            <span>Mail o nowych</span>
            <span className="sw" aria-hidden="true">
              <i />
            </span>
          </button>
        </div>
      </div>

      <div className="of-qfoot" aria-live="polite">
        {p.foot.kind === "undo" ? (
          <div className="ud">
            <span className="t">
              <span className="w-mono">Odrzucona · zniknie z listy</span>
              <b>{p.foot.title}</b>
              <span className="o-fuse" aria-hidden="true" style={{ animationName: p.foot.seq % 2 ? "oFuseA" : "oFuseB" }} />
            </span>
            <button type="button" className="o-act w-f" onClick={p.onUndo}>
              Cofnij <kbd>Z</kbd>
            </button>
          </div>
        ) : p.foot.kind === "thanks" ? (
          <div className="ud ok">
            <span className="t">
              <span className="w-mono">CV wysłane</span>
              <b>{`${p.foot.company} ma już kartkę w Aplikacjach`}</b>
            </span>
            <Link to={PATHS.applications} className="a-lnk w-f">
              Zobacz kartkę
            </Link>
          </div>
        ) : (
          <>
            <span className="pg">
              <span>
                Przejrzane <b>{p.foot.seen}</b> z {p.foot.n}
              </span>
              <span className="bar" aria-hidden="true">
                <i style={{ transform: `scaleX(${p.foot.n ? p.foot.seen / p.foot.n : 0})` }} />
              </span>
            </span>
            <span className="keys" aria-hidden="true">
              <kbd>↑</kbd>
              <kbd>↓</kbd>
              <span>przeglądaj</span>
            </span>
          </>
        )}
      </div>
    </section>
  );
}
