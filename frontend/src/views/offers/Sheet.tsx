import { useState } from "react";

import { fmt, plural } from "@/ui/format";

import { endsSoon, expiry, type Offer, offerById, score, tok, type Token } from "./data";

const ICON = {
  deal: "M4 8h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  place: "M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  level: "M4 20h16 M7 16v-5 M12 16V7 M17 16V4",
  lang: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M3 12h18 M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z",
  start: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M3 10h18 M8 3v4 M16 3v4",
  time: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2",
  gear: "M5 6h14a1 1 0 0 1 1 1v9H4V7a1 1 0 0 1 1-1Z M2 19h20",
};

type Fact = { k: string; v: string; icon: string; warn?: boolean };

/** The facts under "Najważniejsze"; the advert's last days are said in orange */
function factsOf(o: Offer): Fact[] {
  const kinds = o.pay.map((p) => (p[1].includes("UoP") ? "umowa o pracę" : "B2B"));
  const soon = endsSoon(o);
  const facts: Fact[] = [
    { k: "Umowa", v: kinds.join(" lub ") + (o.leave ? `, ${o.leave}` : ""), icon: ICON.deal },
    {
      k: "Tryb pracy",
      v: o.mode + (o.rd ? `, ${o.rd} ${plural(o.rd, ["dzień", "dni", "dni"])} z domu` : "") + (o.mode !== "zdalnie" && o.cities.length ? ` · ${o.cities.join(", ")}` : ""),
      icon: ICON.place,
    },
    { k: "Poziom", v: o.lv + (o.yrs ? ` · od ${o.yrs === 1 ? "roku" : `${o.yrs} lat`} doświadczenia` : ""), icon: ICON.level },
  ];
  if (o.la.length) facts.push({ k: "Język", v: o.la.join(", "), icon: ICON.lang });
  if (o.start) facts.push({ k: "Start", v: o.start, icon: ICON.start });
  facts.push({ k: "Ogłoszenie", v: `dodane ${o.ago}${o.exp ? (soon ? ` · ${expiry(o.left)}` : ` · ważne ${o.exp}`) : ""}`, icon: ICON.time, warn: soon });
  if (o.eq) facts.push({ k: "Sprzęt", v: o.eq, icon: ICON.gear });
  return facts;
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

function Section({ name, note, tone }: { name: string; note?: string; tone?: "good" | "you" }) {
  return (
    <div className="o-sec">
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

type Props = {
  /** The offer on the sheet (it follows the picked one a moment later, once the old page has left); none when the data is empty */
  offer: Offer | undefined;
  /** Its place in the list being looked at (0 when it is not in it) and the list's length */
  pos: number;
  count: number;
  /** The score on the tag, times ten: it counts up to the new offer's */
  tag: number;
  /** The old page is leaving */
  out: boolean;
  /** How many times the page was swapped: its parity picks the keyframes, so the new page animates in every time */
  swap: number;
  fold: boolean;
  onFold: () => void;
  /** The scrolling box, so the view can put a new offer at its top */
  boxRef: React.Ref<HTMLDivElement>;
  /** Another offer of the same company was picked */
  onPick: (id: number) => void;
};

/** The open offer as a document: pay, facts, technologies marked against the CV, the advert's requirements, tasks, benefits, the score explained */
export function Sheet({ offer: o, pos, count, tag, out, swap, fold, onFold, boxRef, onPick }: Props) {
  const mh = o ? o.mu.filter((x) => x[1]).length : 0;
  // The description is folded to a few lines; unfolded, it is for this offer only
  const [whole, setWhole] = useState(-1);
  return (
    <article className="a-sheet" aria-label="Otwarta oferta">
      <span className="a-fold" aria-hidden="true" />
      <div className="a-sin" ref={boxRef}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span className="w-mono" style={{ fontSize: 11.5, lineHeight: "12px", letterSpacing: "0.06em", color: "#8C877D" }}>
            OFERTA
          </span>
          <span className="w-mono" style={{ minWidth: 0, fontSize: 12, lineHeight: "16px", color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {(o && pos ? `${pos} z ${count} · ` : "") + (o ? o.src.map((x) => x[0]).join(" + ") : "")}
          </span>
        </div>
        <span style={{ display: "block", height: 1, marginTop: 14, background: "#3A3731" }} />

        {o ? (
          <div className={`o-doc${out ? " out" : ""}`} style={{ animationName: !swap ? "none" : swap % 2 ? "oDocA" : "oDocB" }}>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", alignItems: "start", columnGap: 16, marginTop: 20 }}>
              <div style={{ minWidth: 0 }}>
                <h2 className="o-title">{o.t}</h2>
                <p style={{ margin: "5px 0 0", fontSize: 13.5, lineHeight: 1.45, color: "#B5B0A6" }}>{[o.c, o.sz, o.ag ? "agencja rekrutacyjna" : ""].filter(Boolean).join(" · ")}</p>
              </div>
              <span className="o-tag" role="img" aria-label={`Ocena dopasowania ${score(o.s)} na 10`}>
                {score(tag / 10)}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 18 }}>
              {o.pay.map((p, i) => (
                <div key={i} style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 10px" }}>
                  <span className={`o-amt${i ? " s" : ""}`}>{p[0]}</span>
                  <span style={{ fontSize: 13, color: "#B5B0A6" }}>{p[1]}</span>
                  {p[2] ? (
                    <span className="w-mono" style={{ fontSize: 12, color: "#8C877D" }}>
                      {p[2]}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>

            <Section name="Najważniejsze" />
            <dl style={{ margin: "8px 0 0" }}>
              {factsOf(o).map((f, i) => (
                <div key={i} className="o-fact">
                  <dt>
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6F86FF" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                      <path d={f.icon} />
                    </svg>
                    {f.k}
                  </dt>
                  <dd style={{ color: f.warn ? "#F0A35E" : "#EFECE5" }}>{f.v}</dd>
                </div>
              ))}
            </dl>

            <Section name="Technologie" note={`masz ${mh} z ${o.mu.length}`} tone={o.mu.length && mh === o.mu.length ? "good" : undefined} />
            <p className="o-sub">Wymagane</p>
            <Tokens list={o.mu.map((x) => tok(x[0], !!x[1]))} />
            {o.ni.length > 0 ? (
              <>
                <p className="o-sub">Mile widziane</p>
                <Tokens list={o.ni.map((x) => (x[1] ? tok(x[0], true) : { n: x[0], cls: "tk o" }))} />
              </>
            ) : null}

            {o.de.length > 0 ? (
              <>
                <Section name="Opis" note="z ogłoszenia" />
                <div className={`o-about${whole === o.id ? " all" : ""}`}>
                  {o.de.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>
                {o.de.join(" ").length > 260 ? (
                  <button type="button" className="o-abt w-f" aria-expanded={whole === o.id} onClick={() => setWhole(whole === o.id ? -1 : o.id)}>
                    {whole === o.id ? "Zwiń opis" : "Pokaż więcej"}
                  </button>
                ) : null}
                {o.dx && whole === o.id ? <p className="o-more" style={{ marginLeft: 0 }}>Reszta opisu w ogłoszeniu</p> : null}
              </>
            ) : null}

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

            <Section name="Historia" />
            <ul className="o-hist">
              {o.hist.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
            <p className="o-srcs">
              {o.src.map((x, i) => (
                <a key={i} className="w-f" href={x[1]} target="_blank" rel="noreferrer">
                  {x[0]}
                  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 17 17 7" />
                    <path d="M8 7h9v9" />
                  </svg>
                </a>
              ))}
            </p>

            {o.co.n > 0 || o.co.ap.length > 0 ? (
              <>
                <Section name="Firma" note={o.co.n ? `${o.co.n} ${plural(o.co.n, ["inna oferta", "inne oferty", "innych ofert"])}` : undefined} tone="you" />
                {o.co.ap.length > 0 ? (
                  <>
                    <p className="o-sub">Twoje aplikacje do tej firmy</p>
                    <ul className="o-co">
                      {o.co.ap.map((a, i) => (
                        <li key={i} className="o-cr">
                          <span className="t">{a[0]}</span>
                          <span className="st">{a[1]}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
                {o.co.of.length > 0 ? (
                  <>
                    <p className="o-sub">Inne oferty tej firmy</p>
                    <ul className="o-co">
                      {o.co.of.map((x) => {
                        // One of yours opens here; the others are said to be outside what you search for
                        const mine = !!offerById(x[0]);
                        const body = (
                          <>
                            <span className="l">
                              <span className="t">{x[1]}</span>
                              <span className="m">
                                {[x[4], x[3]].filter(Boolean).join(" · ")}
                                {mine ? null : <i>poza wymaganiami</i>}
                              </span>
                            </span>
                            {x[2] ? <span className="p">{x[2]}</span> : null}
                            {mine ? (
                              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="m9 6 6 6-6 6" />
                              </svg>
                            ) : null}
                          </>
                        );
                        return (
                          <li key={x[0]}>
                            {mine ? (
                              <button type="button" className="o-cr go w-f" onClick={() => onPick(x[0])}>
                                {body}
                              </button>
                            ) : (
                              <div className="o-cr off">{body}</div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {o.co.n > o.co.of.length ? <p className="o-more">{`+ ${o.co.n - o.co.of.length} więcej`}</p> : null}
                  </>
                ) : null}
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
                <p style={{ margin: "2px 0 6px", fontSize: 12.5, lineHeight: 1.5, color: "#8C877D" }}>Pięć rzeczy z ogłoszenia porównanych z Twoim CV i wymaganiami. Razem najwyżej 10 punktów.</p>
                {partsOf(o).map((p, i) => (
                  // Keyed by place: the bars stay and run to the new offer's widths
                  <div key={i} className="o-part">
                    <span style={{ fontSize: 13, color: "#8C877D" }}>{p.k}</span>
                    <span style={{ minWidth: 0, fontSize: 13.5, fontWeight: 600, color: "#EFECE5" }}>{p.v}</span>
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
