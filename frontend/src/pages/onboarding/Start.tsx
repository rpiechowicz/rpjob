import "./onboarding.css";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";

import { api, type Cv, uploadCv } from "@/api";
import Aurora from "@/components/bits/Aurora";
import BlurText from "@/components/bits/BlurText";
import CountUp from "@/components/bits/CountUp";
import DotGrid from "@/components/bits/DotGrid";
import Folder from "@/components/bits/Folder";
import GlassIcons from "@/components/bits/GlassIcons";
import RotatingText from "@/components/bits/RotatingText";
import ShinyText from "@/components/bits/ShinyText";
import StarBorder from "@/components/bits/StarBorder";
import { num, plural } from "@/format";

import { Arrow, FlowSteps, OnboardingHeader, Tick } from "./parts";

// From every side of IT: development, networks and infrastructure, data, quality, security, business
const ROLES = [
  "Senior Fullstack",
  "Network Engineer",
  "Frontend Developer",
  "DevOps Engineer",
  "Administrator sieci",
  "Data Engineer",
  "Cloud Architect",
  "QA Engineer",
  "Security Analyst",
  "Backend Developer",
  "Mobile Developer",
  "Data Scientist",
  "SAP Consultant",
  "Embedded Developer",
  "Scrum Master",
];
const MAX_MB = 5;
const time = new Intl.DateTimeFormat("pl-PL", { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short" });

type Phase = "idle" | "busy" | "done";
type FileInfo = { name: string; pages: number; size: number };

function sizeText(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function fetchedLabel(iso: string | null | undefined): string {
  if (!iso) return "pobieramy pierwsze oferty";
  const d = new Date(iso);
  const today = d.toDateString() === new Date().toDateString();
  return `pobrane ${today ? "dziś" : day.format(d)} o ${time.format(d)}`;
}

const HOW = [
  { n: "01", t: "Wgrywasz CV", p: "PDF albo DOCX. Raz, potem tylko poprawiasz to, co trzeba.", color: "blue", icon: <UploadIcon size={24} /> },
  { n: "02", t: "Czytamy je regułami", p: "Technologie ze słownika ponad 140 nazw, lata z dat w doświadczeniu, poziom z lat i stanowisk.", color: "purple", icon: <DocCheckIcon /> },
  { n: "03", t: "Dostajesz dopasowania", p: "Każda oferta z oceną 0–10 i powodem. Nowe po pobraniach o 7:00 i 15:00.", color: "green", icon: <TargetIcon /> },
  { n: "04", t: "Wszystkie oferty w jednym miejscu", p: "Zbieramy oferty z portali IT i składamy duplikaty z różnych miast w jedną. Na start No Fluff Jobs, kolejne portale w drodze.", color: "orange", icon: <LayersIcon /> },
  { n: "05", t: "Śledzisz swoje aplikacje", p: "Zapisane, wysłane CV, rozmowy i odpowiedzi. Aplikujesz na stronie ogłoszenia, a my pamiętamy resztę.", color: "teal", icon: <SendIcon />, soon: true },
  { n: "06", t: "Dajemy znać o nowych", p: "Po pobraniach o 7:00 i 15:00 mail, gdy dojdzie oferta pasująca do Twojego wyszukiwania.", color: "pink", icon: <BellIcon />, soon: true },
];

/** The preview's rows: widths of the placeholder bars (%), tech chips (px), how many chips match, the score's tier */
const PREVIEW = [
  { t: 58, m: 34, chips: [58, 74, 50, 64], match: 3, tier: "hi" },
  { t: 66, m: 40, chips: [70, 52, 62], match: 2, tier: "hi" },
  { t: 48, m: 30, chips: [52, 66, 46, 58, 40], match: 2, tier: "mid" },
  { t: 62, m: 36, chips: [64, 48, 56], match: 1, tier: "mid" },
  { t: 54, m: 32, chips: [46, 60, 52, 44], match: 1, tier: "low" },
];
const TABS = ["Wszystkie", "Nowe", "Zapisane", "Wysłane"];

/**
 * 1 · Start (canvas board 1): what rpjob does, the CV upload in the step card, and how it works.
 * The CV goes to the API, which reads it at once; "Analizuj CV" shows that reading step by step.
 */
export function StartPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const meta = useQuery({ queryKey: ["meta"], queryFn: api.meta });
  const cv = useQuery({ queryKey: ["cv"], queryFn: api.cv });
  const [phase, setPhase] = useState<Phase>("idle");
  const [pct, setPct] = useState(0);
  const [file, setFile] = useState<FileInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [hover, setHover] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // A CV already uploaded: shown as ready
  useEffect(() => {
    if (cv.data && phase === "idle") {
      setFile({ name: cv.data.filename, pages: cv.data.pages, size: cv.data.size });
      setPhase("done");
    }
  }, [cv.data, phase]);

  const upload = (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (!/\.(pdf|docx)$/i.test(f.name)) return setError("To nie jest PDF ani DOCX. Zapisz CV w jednym z tych formatów.");
    if (f.size > MAX_MB * 1024 * 1024) return setError(`Plik ma ${sizeText(f.size)}, a przyjmujemy do ${MAX_MB} MB.`);
    const before = phase;
    setPhase("busy");
    setPct(0);
    setFile({ name: f.name, pages: 0, size: f.size });
    uploadCv(f, setPct)
      .then((res: Cv) => {
        qc.setQueryData(["cv"], res);
        setFile({ name: res.filename, pages: res.pages, size: res.size });
        setPct(100);
        setPhase("done");
      })
      .catch((e: Error) => {
        setError(e.message);
        setPhase(before === "done" && cv.data ? "done" : "idle");
        if (cv.data) setFile({ name: cv.data.filename, pages: cv.data.pages, size: cv.data.size });
      });
  };

  const offers = meta.data?.active_offers ?? 0;
  const companies = meta.data?.companies ?? 0;
  const done = phase === "done";

  return (
    <div className="ob-page">
      <div className="ob-aurora" aria-hidden="true">
        <Aurora colorStops={["#4460F0", "#7B5CFF", "#2AA9C9"]} amplitude={1} blend={0.55} speed={0.6} height={0.32} brightness={0.85} />
      </div>
      <div className="ob-dots" aria-hidden="true">
        <DotGrid dotSize={2} gap={26} baseColor="#2A2F3A" activeColor="#4460F0" proximity={120} />
      </div>

      <OnboardingHeader />

      <main className="ob-main">
        <section className="ob-hero">
          <span className="ob-badge ob-fade">
            <span className="ob-pulse" />
            <ShinyText
              text={meta.data ? `${num(offers)} ${plural(offers, ["oferta", "oferty", "ofert"])} IT · ${fetchedLabel(meta.data.last_fetch)}` : "Liczę dzisiejsze oferty…"}
              color="#9CA3AD"
              shineColor="#FFFFFF"
              speed={3.6}
            />
          </span>

          <h1 className="ob-h1">
            <BlurText
              as="span"
              text="Twoja następna praca"
              animateBy="words"
              direction="top"
              delay={90}
              trigger="load"
              className="ob-h1-line"
              wordClassName={(w) => (w > 0 ? "ob-grad" : undefined)}
            />
            <span className="ob-h1-line2">
              <span className="ob-blur" style={{ animationDelay: "330ms" }}>
                jako
              </span>
              <span className="ob-blur" style={{ animationDelay: "420ms" }}>
                <RotatingText
                  texts={ROLES}
                  highlight
                  highlightColor="#4460F0"
                  mainClassName="ob-rot"
                  staggerFrom="first"
                  staggerDuration={0.018}
                  animatePresenceMode="popLayout"
                  rotationInterval={2600}
                />
              </span>
            </span>
          </h1>

          <p className="ob-lede ob-fade" style={{ animationDelay: "700ms" }}>
            Wgraj CV, a policzymy, które z dzisiejszych ofert naprawdę do Ciebie pasują. Bez AI i bez wysyłania CV do firm: aplikujesz zawsze na stronie
            ogłoszenia.
          </p>

          <div className="ob-stats ob-fade" style={{ animationDelay: "850ms" }}>
            <div className="ob-stat">
              <b>{offers ? <CountUp to={offers} separator={" "} duration={1.4} delay={0.7} trigger="load" /> : "–"}</b>
              <span>ofert IT dziś</span>
            </div>
            <div className="ob-stat">
              <b>{companies ? <CountUp to={companies} duration={1.4} delay={0.7} trigger="load" /> : "–"}</b>
              <span>firm</span>
            </div>
            <div className="ob-stat">
              <b>7:00 i 15:00</b>
              <span>nowe oferty co dzień</span>
            </div>
          </div>
        </section>

        <section className="ob-card narrow ob-fade" aria-labelledby="h-cv" style={{ animationDelay: "950ms" }}>
          <div className="ob-steps-wrap">
            <FlowSteps current={1} />
          </div>

          <div className="ob-card-body">
            <div>
              <h2 id="h-cv" className="ob-h2">
                Wgraj swoje CV
              </h2>
              <p className="ob-sub">Z niego uzupełnimy technologie z latami pracy, poziom, języki i miasto. Wszystko poprawisz w następnym kroku.</p>
            </div>

            <input ref={input} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={(e) => upload(e.target.files?.[0])} />
            <StarBorder
              as="button"
              className={`ob-drop${over ? " over" : ""}`}
              color="#93A5FF"
              thickness={1}
              radius={20}
              duration={6}
              backgroundColor="#0F1216"
              borderColor="#262B34"
              aria-label={done ? "CV wgrane, kliknij, by wybrać inny plik" : "Wgraj CV: kliknij albo upuść plik"}
              disabled={phase === "busy"}
              onClick={() => input.current?.click()}
              onPointerEnter={() => setHover(true)}
              onPointerLeave={() => setHover(false)}
              onDragOver={(e: React.DragEvent) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e: React.DragEvent) => {
                e.preventDefault();
                setOver(false);
                upload(e.dataTransfer.files?.[0]);
              }}
            >
              <span className="ob-folder" aria-hidden="true">
                <Folder
                  color="#4460F0"
                  paperColor="#FFFFFF"
                  items={[{ title: "CV" }, { title: "" }, { title: "" }]}
                  open={done || hover || over}
                  openOn="hover"
                  intro={false}
                  draggable={false}
                  zoomOnClick={false}
                  closeOnOutsideClick={false}
                  layout="stack"
                  size={0.6}
                />
              </span>

              {phase === "idle" && (
                <span className="ob-drop-t">
                  <b>Upuść CV tutaj</b>
                  <span>albo kliknij, by wybrać plik z dysku</span>
                  <span className="ob-pick">
                    <span>
                      <UploadIcon size={16} />
                      Wybierz plik
                    </span>
                    <span>PDF lub DOCX, do 5 MB</span>
                  </span>
                </span>
              )}

              {phase === "busy" && file && (
                <span className="ob-file">
                  <span className="ob-file-row">
                    <span className="ob-pdf">{file.name.toLowerCase().endsWith(".docx") ? "DOC" : "PDF"}</span>
                    <span className="ob-file-name">
                      <b>{file.name}</b>
                      <span>{pct < 100 ? `Wgrywam… ${pct}%` : "Czytam plik…"}</span>
                    </span>
                  </span>
                  <span className="ob-progress">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                </span>
              )}

              {done && file && (
                <span className="ob-file">
                  <span className="ob-file-row">
                    <span className="ob-pdf">{file.name.toLowerCase().endsWith(".docx") ? "DOC" : "PDF"}</span>
                    <span className="ob-file-name">
                      <b>{file.name}</b>
                      <span>
                        {file.pages} {plural(file.pages, ["strona", "strony", "stron"])} · {sizeText(file.size)}
                      </span>
                    </span>
                  </span>
                  <span className="ob-ready">
                    <span className="ok">
                      <Tick />
                    </span>
                    <b>Gotowe do analizy</b>
                    <span>kliknij, by zmienić plik</span>
                  </span>
                </span>
              )}
            </StarBorder>

            {error && (
              <div className="ob-err" role="alert">
                {error}
              </div>
            )}

            <div className="ob-privacy">
              <span>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="18" height="11" x="3" y="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </span>
              <p>
                CV zostaje w rpjob i nie trafia do żadnej firmy. Czytamy je regułami: słownik technologii, daty w doświadczeniu, nagłówki sekcji. Bez AI. Usuniesz je
                jednym kliknięciem w Profilu.
              </p>
            </div>
          </div>

          <div className="ob-foot">
            <Link to="/" className="ob-ghost">
              Nie mam CV pod ręką, uzupełnię ręcznie
            </Link>
            <button type="button" className="ob-next" disabled={!done} onClick={() => navigate("/analiza")}>
              Analizuj CV
              <Arrow />
            </button>
          </div>
        </section>

        <section className="ob-how" aria-label="Jak to działa">
          {HOW.map((h, i) => (
            <div key={h.n} className="ob-how-card ob-fade" style={{ animationDelay: `${1050 + i * 120}ms` }}>
              <div className="ob-how-head">
                <GlassIcons items={[{ icon: h.icon, color: h.color }]} size={56} gap={0} columns={1} labels="none" hover="lift" theme="dark" />
                <span>
                  {h.soon && <em className="ob-soon">wkrótce</em>}
                  {h.n}
                </span>
              </div>
              <div>
                <h3>{h.t}</h3>
                <p>{h.p}</p>
              </div>
            </div>
          ))}
        </section>

        <section className="ob-preview ob-fade" aria-labelledby="h-prev" style={{ animationDelay: "1500ms" }}>
          <div>
            <h2 id="h-prev" className="ob-h2">
              Tak zobaczysz swoje oferty
            </h2>
            <p className="ob-sub">Po analizie CV pojawią się tu oferty dopasowane do Ciebie, od najlepszej, każda z oceną i powodem.</p>
          </div>
          <div className="ob-list">
            <div className="ob-tabs" aria-hidden="true">
              {TABS.map((t, i) => (
                <span key={t} className={i === 0 ? "on" : ""}>
                  {t}
                  <i />
                </span>
              ))}
            </div>
            <div aria-hidden="true">
              {PREVIEW.map((r, i) => (
                <div key={i} className="ob-row" style={{ animationDelay: `${i * 120}ms` }}>
                  <span className="ob-sk logo" />
                  <span className="ob-row-b">
                    <span className="ob-sk" style={{ width: `${r.t}%`, height: 14 }} />
                    <span className="ob-sk" style={{ width: `${r.m}%`, height: 10 }} />
                    <span className="ob-row-chips">
                      {r.chips.map((w, j) => (
                        <span key={j} className={`ob-sk chip${j < r.match ? " match" : ""}`} style={{ width: w }} />
                      ))}
                    </span>
                  </span>
                  <span className="ob-row-pay">
                    <span className="ob-sk" style={{ width: 96, height: 14 }} />
                    <span className="ob-sk" style={{ width: 64, height: 10 }} />
                  </span>
                  <span className={`ob-score ${r.tier}`}>
                    <i />
                  </span>
                </div>
              ))}
            </div>
            <div className="ob-list-fade">
              {done ? (
                <button type="button" className="ob-next" onClick={() => navigate("/analiza")}>
                  Analizuj CV i zobacz oferty
                  <Arrow />
                </button>
              ) : (
                <button
                  type="button"
                  className="ob-next"
                  onClick={() => {
                    document.getElementById("h-cv")?.scrollIntoView({ behavior: "smooth", block: "center" });
                    input.current?.click();
                  }}
                >
                  Wgraj CV
                  <Arrow />
                </button>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function UploadIcon({ size = 24 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m17 8-5-5-5 5" />
      <path d="M12 3v12" />
    </svg>
  );
}

function DocCheckIcon() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="m9 15 2 2 4-4" />
    </svg>
  );
}

function TargetIcon() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

function LayersIcon() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
      <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
      <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z" />
      <path d="m21.854 2.147-10.94 10.939" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.268 21a2 2 0 0 0 3.464 0" />
      <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
    </svg>
  );
}
