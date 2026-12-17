import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";

import { fmt, plural, portalOf } from "@/ui/format";
import { PATHS } from "@/ui/Shell";
import type { Application } from "@/views/applications/data";
import { day, STAGES } from "@/views/applications/model";

import { blocksOf, readMinutes } from "./about";
import { endsSoon, expiry, type Offer, offerById, picked, score, tok, type Token, useAbout } from "./data";
import { air, appFacts } from "./sections";

// Each fact its icon, and each icon its own soft colour (the owner: "daj kolory tym ikonom"): strokes only, the labels stay grey
const ICON = {
  deal: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z M14 3v5h5 M9 13h6 M9 17h4", "#93A5FF"],
  place: ["M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z", "#7CCFA4"],
  level: ["M4 20h16 M7 16v-5 M12 16V7 M17 16V4", "#C9B8FF"],
  lang: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M3 12h18 M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z", "#8FCDE3"],
  start: ["M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M3 10h18 M8 3v4 M16 3v4", "#E8C07A"],
  gear: ["M5 6h14a1 1 0 0 1 1 1v9H4V7a1 1 0 0 1 1-1Z M2 19h20", "#D8D4CB"],
} as const;

type Fact = { k: string; v: string; icon: keyof typeof ICON };

/** The facts under "Najważniejsze". When the advert was put up and until when it runs are beside the advert, with its portals */
function factsOf(o: Offer): Fact[] {
  const kinds = o.pay.map((p) => (p[1].includes("UoP") ? "umowa o pracę" : "B2B"));
  const facts: Fact[] = [
    { k: "Umowa", v: kinds.filter((x, i) => kinds.indexOf(x) === i).join(" lub ") + (o.leave ? `, ${o.leave}` : ""), icon: "deal" },
    {
      k: "Tryb pracy",
      v: o.mode + (o.rd ? `, ${o.rd} ${plural(o.rd, ["dzień", "dni", "dni"])} z domu` : "") + (o.mode !== "zdalnie" && o.cities.length ? ` · ${o.cities.join(", ")}` : ""),
      icon: "place",
    },
    { k: "Poziom", v: o.lv + (o.yrs ? ` · od ${o.yrs === 1 ? "roku" : `${o.yrs} lat`} doświadczenia` : ""), icon: "level" },
  ];
  if (o.la.length) facts.push({ k: "Język", v: o.la.join(", "), icon: "lang" });
  if (o.start) facts.push({ k: "Start", v: o.start, icon: "start" });
  if (o.eq) facts.push({ k: "Sprzęt", v: o.eq, icon: "gear" });
  return facts.filter((f) => f.v);
}

/** The technologies in the order that matters to you (the owner: "układaj technologie priorytetem"): the ones you search for,
 * then the others you have, then what the CV lacks; the advert's order within each */
function ranked(list: Offer["mu"]): Offer["mu"] {
  const asked = picked();
  const rank = (x: Offer["mu"][number]) => (x[1] ? (asked.includes(x[0]) ? 0 : 1) : 2);
  return list.map((x, i) => [x, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

/** The five things the score is made of, each with the most it can give */
function partsOf(o: Offer) {
  const mh = o.mu.filter((x) => x[1]).length;
  const nh = o.ni.filter((x) => x[1]).length;
  const top = o.top ? `do ${fmt(o.top)} zł` : "w innej walucie";
  const rows: [string, string, number][] = [
    ["Wymagane", `${mh} z ${o.mu.length}`, 5],
    ["Mile widziane", o.ni.length ? `${nh} z ${o.ni.length}` : "ogłoszenie ich nie podaje", 1],
    ["Poziom", o.lv, 1.5],
    ["Stawka", top, 1.5],
    ["Tryb pracy", o.mode === "zdalnie" ? "zdalnie" : o.cities.includes("Kraków") ? "Kraków" : o.place, 1],
  ];
  return rows.map((p, i) => ({ k: p[0], v: p[1], pts: `${score(o.parts[i])} / ${score(p[2])}`, w: `${Math.round((o.parts[i] / p[2]) * 100)}%` }));
}

function Section({ name, note, tone, dot }: { name: string; note?: string; tone?: "good" | "you"; dot?: "snt" }) {
  return (
    <div className={`o-sec${dot ? ` ${dot}` : ""}`}>
      <span className="tx w-mono">{name}</span>
      <span className="ln" aria-hidden="true" />
      {note ? <span className={`mt w-mono${tone ? ` ${tone}` : ""}`}>{note}</span> : null}
    </div>
  );
}

function Tokens({ list }: { list: Token[] }) {
  return (
    <div className="o-toks">
      {list.map((k, i) => (
        <span key={i} className={k.cls}>
          {k.n}
        </span>
      ))}
    </div>
  );
}

/**
 * The advert's whole description: folded to a few lines with a fade, unfolded in place to its full length by a quiet link
 * (the owner, of a framed button: "zbyt mocne, minimalistycznie ale czytelnie"). Laid out as headings, paragraphs and lists.
 */
function About({ o, scrollBox }: { o: Offer; scrollBox: () => HTMLDivElement | null }) {
  const whole = useAbout(o.id);
  const text = whole ?? o.de.join("\n");
  const blocks = useMemo(() => blocksOf(text), [text]);
  const [open, setOpen] = useState(false);
  const [short, setShort] = useState(false);
  const head = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  // A text that fits the folded height (9.9em, offers.css) needs neither the link nor the fade. Measured against that height,
  // not the box's: while it folds back the box is still tall
  useLayoutEffect(() => {
    const b = box.current;
    const n = inner.current;
    if (b && n) setShort(n.offsetHeight <= parseFloat(getComputedStyle(b).fontSize) * 9.9 + 4);
  }, [text]);
  useLayoutEffect(() => () => clearTimeout(timer.current), []);
  if (!text) return null;
  const cut = whole ? whole.length >= 7990 : !!o.dx;
  const toggle = () => {
    const b = box.current;
    const n = inner.current;
    if (!b || !n) return;
    clearTimeout(timer.current);
    b.style.maxHeight = `${b.offsetHeight}px`;
    void b.offsetHeight;
    if (!open) {
      b.style.maxHeight = `${n.offsetHeight}px`;
      timer.current = window.setTimeout(() => {
        b.style.maxHeight = "none";
      }, 480);
    } else {
      b.style.maxHeight = "";
      // Folded back: the reader returns to where the description starts
      const s = scrollBox();
      const h = head.current;
      if (s && h && h.offsetTop < s.scrollTop) s.scrollTo({ top: h.offsetTop - 12, behavior: "smooth" });
    }
    setOpen(!open);
  };
  return (
    <>
      <div ref={head}>
        <Section name="Opis" note={`z ogłoszenia${whole ? ` · ok. ${readMinutes(whole)} min czytania` : ""}`} />
      </div>
      <div className={`of-about${open ? " open" : ""}${short ? " short" : ""}`} ref={box} id={`of-about-${o.id}`}>
        <div ref={inner}>
          {blocks.map((b, i) =>
            b.k === "h" ? (
              <h4 key={i}>{b.t}</h4>
            ) : b.k === "p" ? (
              <p key={i}>{b.t}</p>
            ) : (
              <ul key={i}>
                {b.items.map((it, j) => (
                  <li key={j} className={it.pic ? "pic" : undefined}>
                    {it.t}
                  </li>
                ))}
              </ul>
            ),
          )}
          {cut && (open || short) ? (
            <p className="cut">
              <a className="w-f" href={o.u} target="_blank" rel="noreferrer">
                {`Reszta w ogłoszeniu na ${portalOf(o.u)}`}
              </a>
            </p>
          ) : null}
        </div>
      </div>
      {short ? null : (
        <button type="button" className="of-more w-f" aria-expanded={open} aria-controls={`of-about-${o.id}`} onClick={toggle}>
          <span key={+open} className="go-tx">{open ? "Zwiń opis" : "Pokaż cały opis"}</span>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      )}
    </>
  );
}

/** Beside the advert, when the CV went there: how far it got on the three stages, when it went, what comes next */
function AppBlock({ a }: { a: Application }) {
  const f = appFacts(a);
  return (
    <>
      <Section name="Twoja aplikacja" dot="snt" />
      <ol className={`of-track${a.closed ? " x" : ""}`} aria-label={`Etap: ${f.stage}`}>
        {STAGES.map((name, i) => (
          <li key={name} className={i < a.reach ? "done" : i === a.reach ? "on" : undefined}>
            <i />
            <span>{name}</span>
          </li>
        ))}
      </ol>
      {a.closed ? <p className="of-ap-x">{`${f.stage}${a.dc ? ` · ${day(a.dc)}` : ""}`}</p> : null}
      <p className="of-ap-when">
        CV poszło <b>{f.sent}</b>
        {f.since !== f.sent ? `, ${f.since}` : ""}
      </p>
      {f.next ? (
        <div className={`of-next${f.quiet ? " warn" : ""}`}>
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2" />
          </svg>
          <span>
            <b>{f.next}</b>
            {f.when ? <small>{f.when}</small> : null}
          </span>
        </div>
      ) : null}
      <Link to={PATHS.applications} className="of-lnk w-f">
        Otwórz w Aplikacjach
        <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h14 M13 6l6 6-6 6" />
        </svg>
      </Link>
    </>
  );
}

/** What else the company has for you: its other offers this search finds, each opening on the sheet, and where you applied there.
 * No words around them (the owner: "minimalistycznie, ten tekst usuń"); a company with nothing more is not shown */
function Company({ o, onPick, rejected }: { o: Offer; onPick: (id: number) => void; rejected: Record<number, boolean> }) {
  const others = o.co.of.filter((x) => offerById(x[0]) && !rejected[x[0]]);
  if (!others.length && !o.co.ap.length) return null;
  return (
    <>
      <Section name="Ta firma" note={others.length ? `jeszcze ${others.length}` : undefined} />
      {others.length ? (
        <ul className="of-co">
          {others.slice(0, 3).map((x) => {
            const other = offerById(x[0]);
            return (
              <li key={x[0]}>
                <button type="button" className="w-f" title="Otwórz tę ofertę" onClick={() => onPick(x[0])}>
                  <span className="s" style={{ "--c": other && other.s >= 8 ? "#93A5FF" : other && other.s >= 7 ? "#C9D1FF" : "#B5B0A6" } as React.CSSProperties}>
                    {other ? score(other.s) : ""}
                  </span>
                  <span className="t">
                    <b>{x[1]}</b>
                    <span>{[air(x[2]), x[3]].filter(Boolean).join(" · ")}</span>
                  </span>
                  <svg className="arw" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              </li>
            );
          })}
          {others.length > 3 ? <li className="x w-mono">{`+ ${others.length - 3}`}</li> : null}
        </ul>
      ) : null}
      {o.co.ap.length ? (
        <p className="of-co-ap">
          {o.co.ap.map((x, i) => (
            <span key={i}>
              <b>{x[0]}</b>
              {x[1]}
            </span>
          ))}
        </p>
      ) : null}
    </>
  );
}

type Props = {
  /** The offer on the sheet (it follows the picked one a moment later, once the old page has left); none when the data is empty */
  offer: Offer | undefined;
  /** The application sent to it, if one was */
  app: Application | undefined;
  /** The score on the tag, times ten: it counts up to the new offer's */
  tag: number;
  /** The old page is leaving */
  out: boolean;
  /** How many times the page was swapped: its parity picks the keyframes, so the new page animates in every time */
  swap: number;
  fold: boolean;
  onFold: () => void;
  /** The scrolling box, so the view can put a new offer at its top */
  boxRef: React.RefObject<HTMLDivElement | null>;
  /** Another offer of the same company was picked */
  onPick: (id: number) => void;
  /** The offers the person rejected: the sheet does not offer to open them */
  rejected: Record<number, boolean>;
  /** The bar over the page: the way to the neighbours and what to do with the offer (a desktop's; a phone has the foot) */
  bar: React.ReactNode;
};

/** The open offer as a document: the advert on the left, what is known around it on the right (one column when the sheet is narrow) */
export function Sheet({ offer: o, app, tag, out, swap, fold, onFold, boxRef, onPick, rejected, bar }: Props) {
  const mh = o ? o.mu.filter((x) => x[1]).length : 0;
  const soon = o ? endsSoon(o) : false;
  return (
    <article className="a-sheet of-sheet" aria-label="Otwarta oferta">
      <span className="a-fold" aria-hidden="true" />
      {bar}
      <div className="a-sin" ref={boxRef}>
        {o ? (
          <div className={`o-doc${out ? " out" : ""}`} style={{ animationName: !swap ? "none" : swap % 2 ? "oDocA" : "oDocB" }}>
            {/* The head: the score before the title, and the pay where the score stood, with what it is counted in under it
                (the owner, 2026-12-03: "przerzuć kwotę w miejsce oceny, a ocenę daj przed title, desc kwoty daj poniżej") */}
            <div className="of-head">
              <span className="o-tag" role="img" aria-label={`Ocena dopasowania ${score(o.s)} na 10`}>
                {score(tag / 10)}
              </span>
              <div style={{ minWidth: 0 }}>
                <h2 className="o-title">{o.t}</h2>
                <p style={{ margin: "5px 0 0", fontSize: 14, lineHeight: 1.45, color: "#B5B0A6" }}>{[o.c, o.sz, o.ag ? "agencja rekrutacyjna" : ""].filter(Boolean).join(" · ")}</p>
              </div>
              {o.pay.length || o.est ? (
                <div className="of-pay">
                  {!o.pay.length && o.est ? (
                    <div className="est">
                      <span className="o-amt">{`≈ ${o.est[0]}`}</span>
                      <span className="d">{o.est[1]}</span>
                      {o.est[5] ? <span className="d w-mono">{o.est[5]}</span> : null}
                    </div>
                  ) : null}
                  {o.pay.map((p, i) => (
                    <div key={i}>
                      <span className={`o-amt${i ? " s" : ""}`}>{p[0]}</span>
                      <span className="d">{p[1]}</span>
                      {p[2] ? <span className="d w-mono">{p[2]}</span> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="of-wide">
              <div className="of-main">
                <Section name="Najważniejsze" />
                <dl style={{ margin: "8px 0 0" }}>
                  {factsOf(o).map((f, i) => (
                    <div key={i} className="o-fact">
                      <dt>
                        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ICON[f.icon][1]} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                          <path d={ICON[f.icon][0]} />
                        </svg>
                        {f.k}
                      </dt>
                      <dd>{f.v}</dd>
                    </div>
                  ))}
                </dl>

                {o.mu.length || o.ni.length ? (
                  <>
                    <Section name="Technologie" note={o.mu.length ? `masz ${mh} z ${o.mu.length}` : undefined} tone={o.mu.length && mh === o.mu.length ? "good" : undefined} />
                    {o.mu.length ? <Tokens list={ranked(o.mu).map((x) => tok(x[0], !!x[1]))} /> : null}
                    {o.ni.length > 0 ? (
                      <>
                        <p className="o-sub">Mile widziane</p>
                        <Tokens list={ranked(o.ni).map((x) => (x[1] ? tok(x[0], true) : { n: x[0], cls: "tk o" }))} />
                      </>
                    ) : null}
                  </>
                ) : null}

                <About key={o.id} o={o} scrollBox={() => boxRef.current} />

                {o.g.length > 0 ? (
                  <>
                    <Section name="Wymagania" note="z ogłoszenia" />
                    {o.g.map((g, i) => (
                      // Keyed by place, as on the board: the page is reused from offer to offer
                      <GroupOf key={i} name={g[0]} items={g[1]} more={g[2]} />
                    ))}
                  </>
                ) : null}

                {o.ta.length > 0 ? (
                  <>
                    <Section name="Zadania" />
                    <ol className="o-ol">
                      {o.ta.map((t, i) => (
                        <li key={i}>
                          <span className="w-mono" style={{ fontSize: 12, lineHeight: "20px", color: "#8C877D" }}>
                            {(i < 9 ? "0" : "") + (i + 1)}
                          </span>
                          <span>{t}</span>
                        </li>
                      ))}
                    </ol>
                    {o.tx > 0 ? (
                      <p className="o-more" style={{ marginLeft: 28 }}>
                        {`+ ${o.tx} więcej w ogłoszeniu`}
                      </p>
                    ) : null}
                  </>
                ) : null}

                {o.be.length > 0 ? (
                  <>
                    <Section name="Benefity" />
                    <p style={{ margin: "10px 0 0", fontSize: 13, lineHeight: 1.7, color: "#B5B0A6" }}>{o.be.join(" · ") + (o.bx ? ` · +${o.bx}` : "")}</p>
                  </>
                ) : null}

                <button type="button" className="o-why w-f" aria-expanded={fold} onClick={onFold}>
                  <span>{`Skąd ocena ${score(o.s)}`}</span>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
                <div className={`a-fold2${fold ? "" : " shut"}`}>
                  <div>
                    <p style={{ margin: "2px 0 6px", fontSize: 13, lineHeight: 1.5, color: "#8C877D" }}>Pięć rzeczy z ogłoszenia porównanych z Twoim CV i wymaganiami. Razem najwyżej 10 punktów.</p>
                    {partsOf(o).map((p, i) => (
                      // Keyed by place: the bars stay and run to the new offer's widths
                      <div key={i} className="o-part">
                        <span style={{ fontSize: 13, color: "#8C877D" }}>{p.k}</span>
                        <span style={{ minWidth: 0, fontSize: 14, fontWeight: 600, color: "#EFECE5" }}>{p.v}</span>
                        <span className="w-mono" style={{ fontSize: 12, textAlign: "right", whiteSpace: "nowrap", color: "#B5B0A6" }}>
                          {p.pts}
                        </span>
                        <span className="bar" aria-hidden="true">
                          <i style={{ width: p.w }} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <aside className="of-side" aria-label="Wokół ogłoszenia">
                {app ? <AppBlock a={app} /> : null}
                <Company o={o} onPick={onPick} rejected={rejected} />
                <Section name="Ogłoszenie" />
                <dl className="of-dl">
                  <div>
                    <dt>Dodane</dt>
                    <dd>{o.ago}</dd>
                  </div>
                  {o.exp ? (
                    <div>
                      <dt>Ważne</dt>
                      <dd>
                        {o.exp}
                        {soon ? <small className="warn">{expiry(o.left)}</small> : null}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>{o.src.length > 1 ? "Na portalach" : "Na portalu"}</dt>
                    <dd className="of-srcs">
                      {o.src.map((x, i) => (
                        <a key={i} className="w-f" href={x[1]} target="_blank" rel="noreferrer">
                          {x[0]}
                          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M7 17 17 7" />
                            <path d="M8 7h9v9" />
                          </svg>
                        </a>
                      ))}
                    </dd>
                  </div>
                </dl>
                {o.hist.length ? (
                  <>
                    <Section name="Historia" />
                    <ul className="o-hist">
                      {o.hist.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </aside>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function GroupOf({ name, items, more }: { name: string; items: string[]; more: number }) {
  return (
    <>
      <p className="o-sub">{name}</p>
      <ul className="o-ul">
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
      {more > 0 ? <p className="o-more">{`+ ${more} więcej w ogłoszeniu`}</p> : null}
    </>
  );
}
