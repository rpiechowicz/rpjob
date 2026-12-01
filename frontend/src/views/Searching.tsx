import "./searching/searching.css";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { getAccount } from "@/account";
import { fmt, num, plural, prefersCalm } from "@/ui/format";
import { Page, PATHS, StepsBar, Tick } from "@/ui/Shell";
import { Pill } from "@/ui/Title";
import { Unreachable } from "@/ui/Unreachable";

import { barWidth, CUTS, type Kind, LAST, LEFT, markSearched, moment, N, openField, plan, RESULT, runSearch, searchNow, sheetNote, statusText } from "./searching/data";
import { Radar } from "./searching/Radar";
import { createRun } from "./searching/run";
import { StarBorder } from "./searching/StarBorder";

/**
 * The title's first words. They blur out and drop in only when the search enters a new part (adverts, what is left, scores, result);
 * within a part ("Zostaje" / "Zostają", following the number) the word just follows, as on the board. The shared Lead rolls on
 * every change of text, so this view keeps its own.
 */
function PartLead({ text, kind }: { text: string; kind: Kind }) {
  const [roll, setRoll] = useState({ text, kind, prev: "", seq: 0 });
  if (roll.kind !== kind) setRoll({ text, kind, prev: roll.text, seq: roll.seq + 1 });
  else if (roll.text !== text) setRoll({ ...roll, text });
  const ref = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState(0);
  const [live, setLive] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setW(el.offsetWidth + 1);
    fit();
    void document.fonts?.ready.then(fit);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // The first width is set at once; only later ones spring
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setLive(true)));
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);
  const odd = roll.seq % 2 === 1;
  return (
    <span className={`s-lead${live ? " live" : ""}`} style={{ width: w || "auto" }}>
      {roll.prev ? (
        <span className="s-lead-out" aria-hidden="true" style={{ animationName: odd ? "sLeadB" : "sLeadA" }}>
          {roll.prev}
        </span>
      ) : null}
      <span className="s-lead-in" ref={ref} style={{ animationName: odd ? "wBlurB" : "wBlur" }}>
        {roll.text}
      </span>
    </span>
  );
}

/**
 * The search itself: every advert a dot on the field, a sweep per requirement, the ones that stay scored.
 * "start" is step 04 of the first run; "app" is a search run again from the app's tabs.
 */
export default function Searching({ mode }: { mode: "start" | "app" }) {
  // A search the server could not run is asked for again from the start
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <Unreachable
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  return <View key={attempt} mode={mode} onFailed={() => setFailed(true)} />;
}

function View({ mode, onFailed }: { mode: "start" | "app"; onFailed: () => void }) {
  // The page starts on what the app already knows, the number of adverts. When motion is unwanted it does not run:
  // it shows the finished search as soon as the answer is in
  const [run] = useState(() => {
    openField(getAccount()?.adverts ?? 0);
    // The first search is shown at length once; a search run again is the same showing in half the time
    return createRun(prefersCalm(), mode === "app" ? 2 : 1.4);
  });
  const [m, setM] = useState(() => moment(run.now()));
  const [dip, setDip] = useState(0);
  // The answer changes what the page counts to, not only the moment it is at
  const [, setAnswers] = useState(0);
  const seen = useRef("");
  const alive = useRef(true);
  const asking = useRef(false);
  const failedRef = useRef(onFailed);
  failedRef.current = onFailed;
  // The search that runs is the saved one, as it was when the page opened
  const [{ title, lines }] = useState(searchNow);

  // The server runs the search while the adverts come in; the rest of the run is planned from its answer
  useEffect(() => {
    alive.current = true;
    runSearch().then(
      (got) => {
        if (!alive.current) return;
        plan(got, run.now());
        run.land();
        setAnswers((n) => n + 1);
      },
      () => {
        if (alive.current) failedRef.current();
      },
    );
    return () => {
      alive.current = false;
    };
  }, [run]);

  useEffect(() => {
    // The words change only when the run reaches something new, not on every frame
    const off = run.subscribe((t) => {
      const next = moment(t);
      const key = JSON.stringify(next);
      if (key === seen.current) return;
      seen.current = key;
      setM(next);
    });
    run.start();
    return () => {
      off();
      run.stop();
    };
  }, [run]);

  const app = mode === "app";
  const { step, kind, nums } = m;
  const done = step >= 9;
  // Each run that reaches its result counts: the first one ends the first run
  useEffect(() => {
    if (done) markSearched();
  }, [done]);
  const skip = () => {
    if (run.skip()) setDip((d) => d + 1);
  };
  // Asked again: the same search over the adverts as they are now. If the server cannot be asked, the last answer runs again
  const replay = () => {
    if (!done || asking.current) return;
    asking.current = true;
    runSearch()
      .then(
        (got) => {
          if (alive.current) plan(got, 0);
        },
        () => undefined,
      )
      .then(() => {
        asking.current = false;
        if (!alive.current) return;
        run.replay();
        setAnswers((n) => n + 1);
      });
  };
  // The words under the field and under the sheet come in again only when their subject changes, not at every count
  const statusKey = step < LAST ? step + 1 : kind === "left" ? 9 : kind === "score" ? 10 : 11;
  const noteKey = kind === "score" ? 1 : kind === "done" ? 2 : 0;
  const srcCls = step < 0 && !m.src ? "now" : m.src ? "done" : "todo";
  const pct = `${m.pct}%`;

  return (
    <Page mode={mode} fit={false} className={`searching ${done ? "is-done" : "is-busy"}`}>
      <main>
        <div className="w-wrap">
          {app ? null : <StepsBar at={4} />}

          <section className="a-hero" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: app ? 56 : 44, textAlign: "center" }}>
            <h1 className="a-h1">
              <PartLead text={m.lead} kind={kind} />
              <span className="w-bl" style={{ animationDelay: "40ms" }}>
                <Pill text={m.pill} />
              </span>
            </h1>
            <p className="w-fade a-lede" style={{ margin: "20px 0 0", maxWidth: 520, fontSize: 16, lineHeight: 1.55, color: "#B5B0A6", textWrap: "balance", animationDelay: "140ms" }}>
              Każda kropka to jedno ogłoszenie. Im bliżej środka, tym lepiej pasuje do Twoich wymagań i CV.
            </p>
          </section>

          <div className="a-work w-fade" style={{ marginTop: 44, animationDelay: "200ms" }}>
            <section className="a-sheet" aria-label="Twoje wyszukiwanie i co po nim zostaje">
              <span className="a-fold" aria-hidden="true" />
              <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                <span className="w-mono" style={{ fontSize: 11.5, lineHeight: "12px", letterSpacing: "0.06em", color: "#8C877D" }}>
                  SZUKAM
                </span>
                <span className="w-mono" style={{ minWidth: 0, fontSize: 12, lineHeight: "16px", color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {title}
                </span>
              </div>
              <span style={{ display: "block", height: 1, marginTop: 14, background: "#3A3731" }} />

              <div className={`s-row ${srcCls}`}>
                <span className="n" aria-hidden="true" />
                <span className="lb">Ogłoszenia</span>
                <span className="vl" style={{ minWidth: 0, fontSize: 15, fontWeight: 600, lineHeight: 1.35, color: m.src ? "#B5B0A6" : "#EFECE5" }}>
                  {RESULT.source}
                </span>
                <span className="ct w-mono" style={{ fontSize: 15, textAlign: "right", color: "#B5B0A6" }}>
                  {m.srcOn ? <span className="s-num">{fmt(nums.src)}</span> : null}
                </span>
                <span className="cu" aria-hidden="true" />
              </div>
              <span className="s-rule">
                <span className="s-fill" style={{ width: m.src ? "100%" : "0%", background: "#3A3731" }} />
              </span>

              <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {lines.map((line, j) => {
                  const state = step > j ? "done" : step === j ? "now" : "todo";
                  const counted = j < m.counted;
                  return (
                    <li key={line.label}>
                      <div className={`s-row ${state}`}>
                        <span className="n w-mono">{state === "done" ? <Tick size={14} label="sprawdzone" /> : `0${j + 1}`}</span>
                        <span className="lb">{line.label}</span>
                        <span className="vl" style={{ minWidth: 0, fontSize: 15, fontWeight: 600, lineHeight: 1.35, color: state === "todo" ? "#8C877D" : "#EFECE5" }}>
                          {line.value}
                        </span>
                        <span className="ct w-mono" style={{ fontSize: 15, textAlign: "right", color: "#EFECE5" }}>
                          {counted ? <span className="s-num">{fmt(nums.rows[j])}</span> : null}
                        </span>
                        <span className="cu w-mono" style={{ fontSize: 12, textAlign: "right", whiteSpace: "nowrap", color: "#8C877D" }}>
                          {counted ? (
                            <span className="s-num" style={{ animationDelay: "40ms" }}>
                              {CUTS[j] ? `−${fmt(CUTS[j])}` : ""}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <span className="s-rule" aria-hidden="true">
                        <span className="s-fill" style={{ width: counted ? barWidth(j) : "0%", opacity: counted ? 1 : 0 }} />
                      </span>
                    </li>
                  );
                })}
              </ol>

              <div className={`s-sumf${step >= 8 ? " on" : ""}`}>
                <div>
                  <div className="s-sum" style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "4px 16px", padding: "20px 0 0 40px" }}>
                    <span className="tot" style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                      <span style={{ fontSize: 26, lineHeight: 1.1, fontWeight: 700, letterSpacing: "-0.02em", color: "#EFECE5" }}>{fmt(nums.sum)}</span>
                      <span style={{ fontSize: 15, fontWeight: 600, color: "#EFECE5" }}>{plural(LEFT, ["oferta pasuje", "oferty pasują", "ofert pasuje"])}</span>
                    </span>
                    <span className="fac w-mono" style={{ fontSize: 12, color: "#8C877D" }}>
                      {`${RESULT.companies} ${plural(RESULT.companies, ["firma", "firmy", "firm"])} · ${RESULT.remotePct}% zdalnie`}
                    </span>
                  </div>
                </div>
              </div>
              <p className="w-mono s-note" aria-live="polite" style={{ margin: "14px 0 0", paddingLeft: 40, minHeight: 18, fontSize: 12, lineHeight: 1.5, color: "#8C877D", animationName: noteKey % 2 ? "sTxtB" : "sTxtA" }}>
                {sheetNote(m)}
              </p>
            </section>

            <div className="s-col" style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
              <Radar
                run={run}
                dip={dip}
                label={
                  CUTS.length
                    ? `Pole szukania: z ${fmt(N)} ogłoszeń ${plural(LEFT, ["zostaje", "zostają", "zostaje"])} ${fmt(LEFT)} ${plural(LEFT, ["oferta", "oferty", "ofert"])}, najlepiej dopasowane w środku`
                    : `Pole szukania: ${fmt(N)} ${plural(N, ["ogłoszenie", "ogłoszenia", "ogłoszeń"])}`
                }
              />

              <div className="s-bar">
                <span className="w-mono s-status" role="status" style={{ animationName: statusKey % 2 ? "sTxtB" : "sTxtA" }}>
                  <span className="s-shiny">{statusText(m, lines)}</span>
                </span>
                <span className="s-swap">
                  <span className="s-run w-mono">
                    <span>{pct}</span>
                    <button
                      type="button"
                      className="a-lnk w-f"
                      onClick={skip}
                      style={{ minHeight: 44, padding: "0 2px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", fontFamily: "'Schibsted Grotesk', system-ui, sans-serif", fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}
                    >
                      Pomiń
                    </button>
                  </span>
                  <span className="s-leg w-mono">
                    <span className="s-key">
                      <i style={{ width: 9, height: 9, background: "#93A5FF" }} />
                      ocena 8 lub więcej
                    </span>
                    <span className="s-key">
                      <i style={{ width: 7, height: 7, background: "#C9D1FF" }} />
                      od 7
                    </span>
                    <span className="s-key">
                      <i style={{ width: 6, height: 6, background: "#B5B0A6" }} />
                      pozostałe
                    </span>
                  </span>
                </span>
              </div>

              <div className="s-fold">
                <div>
                  <dl className="s-res">
                    <div>
                      <dt>Pasuje</dt>
                      <dd>{`${fmt(nums.res[0])} ${plural(LEFT, ["oferta", "oferty", "ofert"])}`}</dd>
                    </div>
                    <div>
                      <dt>Najlepsza ocena</dt>
                      <dd>{num(nums.res[1])} / 10</dd>
                    </div>
                    <div>
                      <dt>Ocena 8 lub więcej</dt>
                      <dd>{`${fmt(nums.res[2])} ${plural(RESULT.from8, ["oferta", "oferty", "ofert"])}`}</dd>
                    </div>
                    <div>
                      <dt>Ocena od 7</dt>
                      <dd>{`${fmt(nums.res[3])} ${plural(RESULT.from7, ["oferta", "oferty", "ofert"])}`}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="a-foot" style={{ marginTop: 56 }}>
          <div className="w-wrap f-wrap" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "10px 24px", paddingTop: 14, paddingBottom: 14 }}>
            <Link
              to={app ? PATHS.myRequirements : PATHS.requirements}
              className="w-f f-bk"
              aria-label="Zmień wymagania"
              style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, borderRadius: 8, fontSize: 14.5, fontWeight: 600, textDecoration: "none" }}
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 12H5" />
                <path d="m11 6-6 6 6 6" />
              </svg>
              <span className="tx">Zmień wymagania</span>
            </Link>
            <div className="f-r" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: "10px 20px", minWidth: 0, marginLeft: "auto" }}>
              <button
                type="button"
                className="a-lnk w-f f-s s-again"
                onClick={replay}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, minHeight: 44, padding: "0 8px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}
              >
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                </svg>
                Szukaj jeszcze raz
              </button>
              <span className="s-ctaw f-go">
                <StarBorder run={run} />
                {/* One button the whole run. Until the result is in it is not a way anywhere, for the keyboard too */}
                <Link
                  to={PATHS.offers}
                  className="s-cta w-f"
                  aria-disabled={done ? "false" : "true"}
                  aria-label={done ? `Zobacz ${fmt(LEFT)} ${plural(LEFT, ["ofertę", "oferty", "ofert"])}` : `Szukam ofert, ${pct}`}
                  onClick={(e) => {
                    if (!done) e.preventDefault();
                  }}
                >
                  <i aria-hidden="true" style={{ width: pct }} />
                  <span>
                    <span className="a s-shiny">Szukam ofert</span>
                    <span className="b">{`Zobacz ${fmt(LEFT)} ${plural(LEFT, ["ofertę", "oferty", "ofert"])}`}</span>
                  </span>
                  <span className="r">
                    <span className="a w-mono" style={{ fontSize: 12.5, fontWeight: 400, color: "#B5B0A6" }}>
                      {pct}
                    </span>
                    <svg className="b w-arr" aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14" />
                      <path d="m13 6 6 6-6 6" />
                    </svg>
                  </span>
                </Link>
              </span>
            </div>
          </div>
        </div>
      </main>
    </Page>
  );
}
