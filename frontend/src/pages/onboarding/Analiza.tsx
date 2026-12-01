import "./onboarding.css";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import { api, type CvAnalysis, type CvLine } from "@/api";
import CountUp from "@/components/bits/CountUp";
import DecryptedText from "@/components/bits/DecryptedText";
import DotGrid from "@/components/bits/DotGrid";
import TextType from "@/components/bits/TextType";
import { plural, roleLabel } from "@/format";

import { Arrow, FlowSteps, OnboardingHeader, Tick } from "./parts";
import { FocusCard, MAX_FOCUS, SkillsCard, shortCompany } from "./SkillsCard";

/** How long each rule shows (ms): the reading is instant, this is the showing of it */
const RULE_MS = [700, 800, 1100, 900, 600, 600];
const TOTAL = RULE_MS.reduce((a, b) => a + b, 0);
const START_DELAY = 500;
const LEGEND = [
  { t: "technologie", c: "rgba(68,96,240,.75)" },
  { t: "daty", c: "rgba(30,158,116,.8)" },
  { t: "sekcje", c: "rgba(123,92,255,.8)" },
  { t: "języki i miasto", c: "rgba(240,163,94,.9)" },
];

type Reveal = { sec: boolean; tech: boolean; date: boolean; lang: boolean };

/** One CV line with its findings marked, lit up once the rule that finds them has run */
function Marked({ line, on, lead = 0 }: { line: CvLine; on: Reveal; lead?: number }) {
  const out: ReactNode[] = [];
  let at = 0;
  if (lead > 0) {
    // A group's name in front of its list: "Databases PostgreSQL, MySQL" -> "DATABASES" as a label
    out.push(
      <span key="lead" className="an-glabel in">
        {line.text.slice(0, lead).trim()}
      </span>,
    );
    at = lead;
  }
  for (const [a, b, kind] of [...line.marks].sort((x, y) => x[0] - y[0])) {
    if (a < at) continue;
    if (a > at) out.push(<Fragment key={`t${at}`}>{line.text.slice(at, a)}</Fragment>);
    const lit = kind.startsWith("tech:") ? (on.tech ? " tech" : "") : kind === "date" ? (on.date ? " date" : "") : on.lang ? " lang" : "";
    out.push(
      <span key={`m${a}`} className={`mk${lit}`}>
        {line.text.slice(a, b)}
      </span>,
    );
    at = b;
  }
  if (at < line.text.length) out.push(<Fragment key={`t${at}`}>{line.text.slice(at)}</Fragment>);
  return <>{out}</>;
}

/** How long the group name in front of a skills list is ("Cloud / DevOps " before "AWS, Docker"), 0 when there is none */
function groupLead(line: CvLine): number {
  const first = Math.min(...line.marks.filter((m) => m[2].startsWith("tech:")).map((m) => m[0]));
  if (!Number.isFinite(first) || first === 0) return 0;
  const head = line.text.slice(0, first);
  return head.trim().length <= 24 && !/[,.;]/.test(head) ? first : 0;
}

const noLead = () => 0;

/**
 * The PDF's lines joined back into paragraphs, so the text flows in a narrow column instead of
 * breaking where the PDF did. A new paragraph at a bullet, a label, a group's name, after a full
 * stop or a colon, after a short line (a title, an address) or a line ending in a year.
 */
function paragraphs(lines: CvLine[], lead: (ln: CvLine) => number): CvLine[][] {
  const out: CvLine[][] = [];
  let prev: CvLine | null = null;
  for (const ln of lines) {
    const p = prev?.text.trim() ?? "";
    const t = ln.text.trim();
    const fresh =
      !prev ||
      ln.bullet ||
      ln.label ||
      prev.label ||
      lead(ln) > 0 ||
      /[.!?:;]$/.test(p) ||
      /\d{4}$/.test(p) ||
      p.includes(" | ") ||
      /^(stack|tech\w*)\s*:/i.test(t) ||
      // a list goes on after a comma; otherwise a short line is a title or an address ("Scoffie", "scoffie.app")
      (!/,$/.test(p) && (p.length < 32 || (t.length < 32 && /^[A-ZĄĆĘŁŃÓŚŹŻ]/.test(t))));
    if (fresh) out.push([ln]);
    else out[out.length - 1].push(ln);
    prev = ln;
  }
  return out;
}

function Joined({ lines, on, lead }: { lines: CvLine[]; on: Reveal; lead: (ln: CvLine) => number }) {
  return (
    <>
      {lines.map((ln, k) => (
        <Fragment key={k}>
          {k > 0 && " "}
          <Marked line={ln} on={on} lead={k === 0 ? lead(ln) : 0} />
        </Fragment>
      ))}
    </>
  );
}

/** The CV as text, laid out like a page: the header, then each section with its positions */
function Paper({ a, on, scanning, pct }: { a: CvAnalysis; on: Reveal; scanning: boolean; pct: number }) {
  const [first, second, ...rest] = a.header;
  return (
    <div className={`an-paper${scanning ? "" : " scroll"}`} tabIndex={scanning ? -1 : 0} aria-label="Podgląd CV">
      {scanning && <span className="an-beam" aria-hidden="true" style={{ top: `calc(${pct}% - 70px)` }} />}
      <div className="an-person">
        {first && (
          <span className="n">
            <Marked line={first} on={on} />
          </span>
        )}
        {second && (
          <span className="t">
            <Marked line={second} on={on} />
          </span>
        )}
        {rest.map((ln, i) => (
          <span key={i} className="c">
            <Marked line={ln} on={on} />
          </span>
        ))}
      </div>
      {a.sections.map((s, si) => (
        <div key={si} className="an-sec">
          <span className={`an-sec-h${on.sec ? " on" : ""}`}>
            <span>{s.title}</span>
            <em>sekcja</em>
          </span>
          {s.entries.map((e, ei) => (
            <div key={ei} className="an-entry">
              <div className="an-entry-h">
                <b>{e.role || e.company}</b>
                <span className={`mk${on.date ? " date" : ""}`}>{e.dates}</span>
              </div>
              {(e.role ? e.company : "") || e.location ? (
                <span className="an-entry-co">{[e.role ? e.company : "", e.location].filter(Boolean).join(" · ")}</span>
              ) : null}
              {paragraphs(e.lines, noLead).map((para, li) => (
                <div key={li} className="an-line">
                  <i>{para[0].bullet ? "•" : ""}</i>
                  <span>
                    <Joined lines={para} on={on} lead={noLead} />
                  </span>
                </div>
              ))}
            </div>
          ))}
          {paragraphs(s.lines, s.key === "skills" ? groupLead : noLead).map((para, li) =>
            para[0].label ? (
              <span key={li} className="an-glabel">
                {para[0].text}
              </span>
            ) : (
              <div key={li} className="an-line">
                {para[0].bullet && <i>•</i>}
                <span>
                  <Joined lines={para} on={on} lead={s.key === "skills" ? groupLead : noLead} />
                </span>
              </div>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * 2 · Analiza (canvas board 2): the CV page lights up as each rule runs, the rules tick off with
 * what they found, then the result: who the CV says you are, the skills with years (star the ones
 * you look for work in) and what to check. "Dalej" saves it to the profile and opens the search.
 */
export function AnalizaPage() {
  const navigate = useNavigate();
  const cv = useQuery({ queryKey: ["cv"], queryFn: api.cv });
  const a = cv.data?.analysis;
  const [t, setT] = useState(0);
  const [run, setRun] = useState(0);
  const [stars, setStars] = useState<Set<string> | null>(null);
  const [checks, setChecks] = useState<Record<string, "add" | "skip">>({});

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    if (cv.isSuccess && !cv.data) navigate("/start", { replace: true });
  }, [cv.isSuccess, cv.data, navigate]);
  useEffect(() => {
    if (a && stars === null) setStars(new Set(a.focus));
  }, [a, stars]);

  // The showing of the rules: a clock from 0 to TOTAL, again on "Powtórz"
  useEffect(() => {
    if (!a) return;
    const start = performance.now() + START_DELAY;
    setT(0);
    let raf = 0;
    const tick = () => {
      const now = Math.max(0, performance.now() - start);
      setT(Math.min(TOTAL, now));
      if (now < TOTAL) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [a, run]);

  const apply = useMutation({
    mutationFn: () => api.applyCv({ focus: [...(stars ?? [])], checks }),
    onSuccess: (r) => navigate(`/wymagania?search=${r.search_id}`),
  });

  const view = useMemo(() => {
    let acc = 0;
    let step = RULE_MS.length;
    let into = 0;
    for (let i = 0; i < RULE_MS.length; i++) {
      if (t < acc + RULE_MS[i]) {
        step = i;
        into = t - acc;
        break;
      }
      acc += RULE_MS[i];
    }
    return { step, into, done: t >= TOTAL, pct: Math.round((t / TOTAL) * 100) };
  }, [t]);

  if (!a) {
    return (
      <div className="ob-page">
        <OnboardingHeader />
        <main className="ob-main an-main">
          <section className="ob-card wide" aria-busy="true">
            <div className="ob-steps-wrap">
              <FlowSteps current={2} />
            </div>
            <div className="an-grid">
              <span className="an-sk" style={{ height: 420 }} />
              <span className="an-sk" style={{ height: 760 }} />
            </div>
          </section>
        </main>
      </div>
    );
  }

  const { step, done, pct } = view;
  const on: Reveal = { sec: done || step >= 1, tech: done || step >= 2, date: done || step >= 3, lang: done || step >= 5 };
  const role = a.person.title || a.sections.flatMap((s) => s.entries)[0]?.role || "Twój profil";
  const initials = (a.person.name || "RP")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const star = (name: string) =>
    setStars((prev) => {
      const next = new Set(prev ?? a.focus);
      if (next.has(name)) next.delete(name);
      else if (next.size < MAX_FOCUS) next.add(name); // the search takes up to six
      return next;
    });

  return (
    <div className="ob-page">
      <div className="ob-glow" aria-hidden="true" />
      <div className="ob-dots faint" aria-hidden="true">
        <DotGrid dotSize={2} gap={26} baseColor="#252A34" activeColor="#4460F0" proximity={110} />
      </div>
      <OnboardingHeader />

      <main className="ob-main an-main">
        <section className="ob-card wide" aria-labelledby="h-an">
          <EdgeLoader pct={pct} done={done} />
          <div className="ob-steps-wrap">
            <FlowSteps current={2} />
          </div>

          <div className="an-title">
            <div>
              <h2 id="h-an" className="ob-h2">
                Analiza CV
              </h2>
              <p className="ob-sub">
                Czytamy je regułami: słownik technologii, daty w doświadczeniu, nagłówki sekcji. Bez AI. Każdy wynik pokazujemy z miejscem w CV, a wszystko możesz
                poprawić.
              </p>
            </div>
            <div className="an-tools">
              <button type="button" className="an-icon-btn" aria-label="Przeczytaj CV jeszcze raz" title="Przeczytaj CV jeszcze raz" onClick={() => setRun((r) => r + 1)}>
                <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                </svg>
              </button>
            </div>
          </div>

          <div className="an-grid">
            <div className="an-results">
              {!done ? (
                <>
                  <div className="an-card">
                    <div className="an-read-h">
                      <b>Czytam CV</b>
                      <span>{pct}%</span>
                    </div>
                    <span className="ob-progress">
                      <span style={{ width: `${pct}%` }} />
                    </span>
                    <ol className="an-rules">
                      {a.steps.map((r, i) => {
                        const isDone = i < step;
                        const isNow = i === step;
                        return (
                          <li key={r.label} className="an-rule">
                            <span className="an-rule-ico">
                              {isDone ? (
                                <span className="ok">
                                  <Tick size={11} stroke={3.4} />
                                </span>
                              ) : isNow ? (
                                <svg className="an-spin" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#93A5FF" strokeWidth="2.6" strokeLinecap="round">
                                  <path d="M21 12a9 9 0 1 1-6.2-8.6" />
                                </svg>
                              ) : (
                                <span className="todo" />
                              )}
                            </span>
                            <span className="an-rule-t">
                              <b className={isDone || isNow ? "" : "todo"}>{r.label}</b>
                              <span>
                                {isDone && r.detail}
                                {isNow && (
                                  <TextType key={`${run}-${i}`} as="span" text={r.detail} typingSpeed={13} loop={false} showCursor cursorCharacter="|" cursorBlinkDuration={0.5} />
                                )}
                              </span>
                            </span>
                            <time>{isDone ? `${(RULE_MS[i] / 1000).toFixed(1).replace(".", ",")} s` : ""}</time>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                  <div className="an-card" aria-hidden="true">
                    <span className="an-sk" style={{ width: "60%", height: 22 }} />
                    <span className="an-sk" style={{ width: "40%", height: 14 }} />
                    <span className="an-sk" style={{ width: "100%", height: 160, marginTop: 6 }} />
                  </div>
                </>
              ) : (
                <>
                  <div className="an-card an-who an-res">
                    <div className="an-who-h">
                      <span className="an-who-av">{initials}</span>
                      <span>
                        <small>Z CV wychodzi</small>
                        <strong>
                          <DecryptedText key={run} text={role} animateOn="view" sequential revealDirection="start" speed={28} />
                        </strong>
                      </span>
                    </div>
                    <Facts a={a} run={run} />
                  </div>

                  <FocusCard a={a} stars={stars ?? new Set(a.focus)} onStar={star} />
                  <SkillsCard key={run} a={a} stars={stars ?? new Set(a.focus)} onStar={star} />

                  {a.checks.length > 0 && <Checks list={a.checks} value={checks} onChange={(key, v) => setChecks((c) => ({ ...c, [key]: v }))} />}
                  {apply.error && (
                    <div className="ob-err" role="alert">
                      Nie udało się zapisać: {(apply.error as Error).message}
                    </div>
                  )}
                </>
              )}
            </div>

            <aside className="an-doc" aria-label="Twoje CV">
              <div className="an-doc-file">
                <span className="ob-pdf sm">{a.file.name.toLowerCase().endsWith(".docx") ? "DOC" : "PDF"}</span>
                <span>
                  <b>{a.file.name}</b>
                  <span className="meta">
                    {a.file.pages} {plural(a.file.pages, ["strona", "strony", "stron"])}
                  </span>
                </span>
              </div>
              <div className="an-legend">
                {LEGEND.map((l) => (
                  <span key={l.t}>
                    <i style={{ background: l.c }} />
                    {l.t}
                  </span>
                ))}
              </div>
              <Paper a={a} on={on} scanning={!done} pct={pct} />
            </aside>
          </div>

          <div className="ob-foot">
            <Link to="/start" className="ob-ghost">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m15 18-6-6 6-6" />
              </svg>
              Wgraj inne CV
            </Link>
            <button type="button" className="ob-next" disabled={!done || apply.isPending} onClick={() => apply.mutate()}>
              Dalej: czego szukasz
              <Arrow />
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

/** Skills the profile leaves out unless switched on: used long ago, or named with a "trochę" */
function Checks({ list, value, onChange }: { list: CvAnalysis["checks"]; value: Record<string, "add" | "skip">; onChange: (key: string, v: "add" | "skip") => void }) {
  const stale = list.every((c) => c.key.startsWith("stale-"));
  return (
    <div className="an-card an-old an-res" style={{ animationDelay: "240ms" }}>
      <div className="ck-head">
        <span className="ck-ico">
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5M12 7v5l3 2" />
          </svg>
        </span>
        <span className="ck-t">
          <b>{stale ? "Dawniej używane" : "Do potwierdzenia"}</b>
          <small>
            {stale ? "Ostatnio ponad 5 lat temu i nie ma ich w Umiejętnościach" : "Wspomniane z dopiskiem albo dawno"}, więc nie trafią do profilu. Włącz te, które chcesz mieć.
          </small>
        </span>
      </div>
      <ul className="ck-list">
        {list.map((ck) => {
          const on = value[ck.key] === "add";
          const year = /^stale-(\d{4})$/.exec(ck.key)?.[1];
          const meta = year
            ? `ostatnio w ${year}${ck.sources?.length ? ` · ${ck.sources.map(shortCompany).join(", ")}` : ""}`
            : ck.why.charAt(0).toUpperCase() + ck.why.slice(1);
          return (
            <li key={ck.key} className={on ? "on" : ""}>
              <span className="ck-what">
                <span className="ck-names">
                  {ck.names.map((n) => (
                    <span key={n}>{n}</span>
                  ))}
                </span>
                <small>{meta}</small>
              </span>
              <button type="button" role="switch" aria-checked={on} className="ck-toggle" onClick={() => onChange(ck.key, on ? "skip" : "add")}>
                <span>
                  {on ? "W profilu" : "Dodaj"} · {ck.years} {plural(ck.years, ["rok", "lata", "lat"])}
                </span>
                <span className="ck-switch" aria-hidden="true">
                  <i />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const ICONS = {
  roles: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  years: <path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z" />,
  level: <path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3Z" />,
  city: (
    <>
      <path d="M20 10c0 4.99-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 14.99 4 10a8 8 0 0 1 16 0" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  lang: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20" />
    </>
  ),
};

/** The four facts, each with what it is first and where it comes from under it; then why the level is what it is */
function Facts({ a, run }: { a: CvAnalysis; run: number }) {
  const entries = a.sections.flatMap((s) => s.entries);
  const remote = entries.filter((e) => /remote|zdaln/i.test(e.location ?? "")).length;
  const since = a.first_job ? `${a.first_job.slice(5, 7)}.${a.first_job.slice(0, 4)}` : null;
  const foreign = a.languages.find((l) => l.code !== "pl") ?? a.languages[0];
  const others = a.languages.filter((l) => l !== foreign).map((l) => `${l.name}${l.level ? ` ${l.level}` : ""}`);
  const latest = entries[0]?.role ?? "";
  const facts = [
    {
      k: "years",
      label: "Doświadczenie",
      color: "#7C93FF",
      value: (
        <>
          <CountUp key={run} to={a.total_years} duration={0.8} trigger="load" /> {plural(a.total_years, ["rok", "lata", "lat"])}
        </>
      ),
      sub: since ? `od ${since} · ${entries.length} ${plural(entries.length, ["stanowisko", "stanowiska", "stanowisk"])}` : "bez dat w CV",
    },
    {
      k: "level",
      label: "Poziom",
      color: "#B49BFF",
      value: a.level ?? "–",
      sub: a.level_from === "title" ? "z tytułu CV" : a.level_from === "role" ? "z ostatniego stanowiska" : a.level ? "z lat pracy" : "ustawisz w następnym kroku",
    },
    ...(a.roles.length
      ? [
          {
            k: "roles",
            label: "Role",
            color: "#E86FA5",
            value: <>{a.roles.map(roleLabel).join(" · ")}</>,
            sub: "trafią do wyszukiwania",
          },
        ]
      : []),
    {
      k: "city",
      label: "Miasto",
      color: "#F0A35E",
      value: a.city ?? "–",
      sub: remote ? `${remote} z ${entries.length} ${plural(entries.length, ["stanowisko", "stanowiska", "stanowisk"])} zdalnie` : a.city ? "z nagłówka CV" : "nie podane",
    },
    {
      k: "lang",
      label: foreign ? foreign.name.charAt(0).toUpperCase() + foreign.name.slice(1) : "Języki",
      color: "#4FC7B4",
      value: foreign ? foreign.level || "tak" : "–",
      sub: others.length ? others.join(", ") : foreign ? "z sekcji Języki" : "nie podane",
    },
  ];
  // Why the level: each source, what it says, the level it gives; the deciding one marked
  const levelOf = (y: number) => (y < 2 ? "Junior" : y < 5 ? "Mid" : "Senior");
  const yrs = (y: number) => `${y} ${plural(y, ["rok", "lata", "lat"])}`;
  const sources: { src: string; val: string; level: string; key: boolean }[] = [];
  if (entries.length && since)
    sources.push({ src: "Daty w CV", val: `${yrs(a.total_years)} · ${entries.length} ${plural(entries.length, ["stanowisko", "stanowiska", "stanowisk"])} od ${since}`, level: levelOf(a.total_years), key: a.level_from === "years" });
  if (a.stated_years) sources.push({ src: "Opis w CV", val: `„${yrs(a.stated_years)}” doświadczenia`, level: levelOf(a.stated_years), key: false });
  if (a.level_from === "title" && a.level) sources.push({ src: "Tytuł CV", val: a.person.title, level: a.level, key: true });
  if (a.level_from === "role" && a.level) sources.push({ src: "Ostatnia rola", val: latest, level: a.level, key: true });
  const agree = sources.filter((x) => x.level === a.level).length;
  const allAgree = agree === sources.length;
  return (
    <div className="an-kv">
      {facts.map((f) => (
        <div key={f.k} className={`an-kv-row ${f.k}`}>
          <div className="an-kv-main">
            <span className="ico" style={{ ["--fc" as string]: f.color }}>
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                {ICONS[f.k as keyof typeof ICONS]}
              </svg>
            </span>
            <span className="lab">{f.label}</span>
            <b className="val">{f.value}</b>
            <span className="ctx">
              <span className="ctx-t" title={f.sub}>
                {f.sub}
              </span>
              {f.k === "level" && a.level && sources.length > 1 && (
                <span className={`an-agree ${allAgree ? "ok" : "warn"}`}>
                  {allAgree ? <Tick size={11} stroke={3.4} /> : null}
                  {allAgree ? "zgodne z datami i opisem" : `${agree} z ${sources.length} źródeł się zgadza`}
                </span>
              )}
            </span>
          </div>
        </div>
      ))}
      {!a.level && <p className="an-why">{a.level_why}</p>}
    </div>
  );
}

/** The reading on the card's top edge: a thin line that fills, its ends fading into the corners */
function EdgeLoader({ pct, done }: { pct: number; done: boolean }) {
  return (
    <span className={`an-edge${done ? " done" : ""}`} aria-hidden="true">
      <span style={{ width: `${done ? 100 : pct}%` }} />
    </span>
  );
}
