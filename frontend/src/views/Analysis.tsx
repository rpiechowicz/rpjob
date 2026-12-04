import "./analysis/analysis.css";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useGaps } from "@/account";
import { Page, StepsBar } from "@/ui/Shell";
import { Pill, Title } from "@/ui/Title";

import { checksNow, cvOnFile, dropNewCv, keepChecks, keepNewCv, keepPicks, MAX_FOCUS, type NewCv, NO_DIFF, picksNow, searchedNow, sendNewCv, TOTAL_MS, TOTAL_TEXT } from "./analysis/data";
import { AppFoot, StartFoot } from "./analysis/Foot";
import { Beyond, Confirm, Diff, Gaps, Learning, Missing, Profile, roleSourceOf, Technologies, Unknown } from "./analysis/Results";
import { Rules, stepAt } from "./analysis/Rules";
import { Sheet } from "./analysis/Sheet";
import { ease, useReading } from "./analysis/useReading";
import { type CvProblem, problemFrom, problemWith } from "./welcome/data";

type Mode = "start" | "app";

/**
 * What the CV says, read by rules. "start": step 02 of the first run, the reading shown as it happens, then its results
 * with ticks to pick what to search in. "app": the tab "CV", the CV on file shown as read; a newer one can take its place.
 */
export default function Analysis({ mode }: { mode: Mode }) {
  // The two routes render the same component: the key keeps one mode's state from leaking into the other
  return <View key={mode} mode={mode} />;
}

function View({ mode }: { mode: Mode }) {
  const app = mode === "app";
  // The CV on file as it was when the view opened: saving a newer one leads away from here
  const [stored] = useState(cvOnFile);
  const reading = useReading(app, stored.role);
  const { phase, t, done, role } = reading;

  const [searched] = useState(searchedNow);
  const [picks, setPicks] = useState<Record<string, boolean>>(picksNow);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [checks, setChecks] = useState<Record<string, true>>(checksNow);
  const [hover, setHover] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  // The newer CV of the tab: the file picked, what the server read from it, and why it would not take a file
  const [newName, setNewName] = useState("");
  const [newer, setNewer] = useState<NewCv | null>(null);
  const [problem, setProblem] = useState<CvProblem | null>(null);
  const sendingFile = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const gaps = useGaps();
  useEffect(() => () => sendingFile.current?.abort(), []);

  // What is ticked here is where the requirements start; a confirmed skill is saved at once
  useEffect(() => {
    if (!app) keepPicks(picks);
  }, [app, picks]);
  useEffect(() => keepChecks(checks), [checks]);

  // From 'read' on the new CV is the one on the sheet; what it says replaces the old only once it is read
  const sending = app && phase === "up";
  const two = app && !!newer && (phase === "read" || phase === "new");
  const fresh = two && phase === "new";
  const busy = sending || !done;
  const cv = two ? newer.reading : stored;
  const said = fresh ? newer.reading : stored;
  const skills = said.skills;
  // What the newer CV changes stays readable while its section folds away
  const lastDiff = useRef(NO_DIFF);
  if (newer) lastDiff.current = newer.diff;
  const diff = lastDiff.current;
  const [step] = stepAt(t);
  const percent = Math.round(Math.min(1, t / TOTAL_MS) * 100);
  const shown = sending ? reading.up : percent;
  const years = said.profile.years ? Math.max(1, Math.round(said.profile.years * ease(Math.min(1, reading.since / 800)))) : 0;
  // The unsure skills the person confirmed, by name: on the sheet each becomes a technology like the others
  const confirmed: Record<string, boolean> = {};
  cv.checks.forEach((c) => {
    if (checks[c.key]) c.names.forEach((name) => (confirmed[name] = true));
  });
  const listed = new Set(skills.map((s) => s.name));
  const unsure = said.checks.reduce((n, c) => n + c.names.filter((name) => !listed.has(name)).length, 0);

  // What the busy button last said stays on it while it fades out
  const lastBusy = useRef("");
  if (busy) lastBusy.current = sending ? `Wgrywam… ${reading.up}%` : `Czytam CV… ${percent}%`;

  // While roles change the pill keeps the widest it has shown, so the line does not jump; the last one fits exactly
  const hero = useRef<HTMLElement>(null);
  const [hold, setHold] = useState(0);
  useLayoutEffect(() => {
    if (done) {
      setHold(0);
      return;
    }
    const el = hero.current?.querySelector<HTMLElement>(".w-rin");
    if (el) setHold((h) => Math.max(h, el.offsetWidth + 1));
  }, [role, done]);

  const fold = () => {
    setRulesOpen(false);
    setAll(false);
    setOpen(null);
    setHover(null);
  };
  const replay = () => {
    setRulesOpen(false);
    reading.run();
  };
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Emptied, so picking the same file again still counts as a change
    e.target.value = "";
    if (!file || phase !== "rest") return;
    const wrong = problemWith(file);
    setProblem(wrong);
    if (wrong) return;
    const mine = new AbortController();
    sendingFile.current = mine;
    setNewName(file.name);
    fold();
    // The server reads it and keeps it beside the one on file; nothing of the person's changes until "Zapisz"
    const sent = sendNewCv(file, mine.signal).then((got) => {
      setNewer(got);
      return got.reading.role;
    });
    reading.upload(sent, (why) => {
      if (!mine.signal.aborted) setProblem(problemFrom(why));
    });
  };
  const keep = () => {
    fold();
    sendingFile.current?.abort();
    if (newer) dropNewCv();
    setNewer(null);
    reading.keep();
  };
  const save = () => {
    if (newer) keepNewCv(newer);
  };
  const toggle = (key: string) =>
    setChecks((now) => {
      const next = { ...now };
      if (next[key]) delete next[key];
      else next[key] = true;
      return next;
    });
  const pick = (name: string) =>
    setPicks((p) => {
      const m = { ...p };
      if (m[name]) delete m[name];
      else if (Object.keys(m).length < MAX_FOCUS) m[name] = true;
      return m;
    });

  const state = app ? `an ${busy ? "ph-busy" : phase === "new" ? "ph-new" : "ph-rest"}` : "an";
  return (
    <Page mode={mode} fit className={state}>
      <main>
        <div className="w-wrap">
          {app ? null : <StepsBar at={2} />}

          <section ref={hero} className="a-hero" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: app ? 56 : 44, textAlign: "center" }}>
            {app ? (
              <Title lead={two ? "Z nowego CV wychodzi" : "Z CV wychodzi"} pill={role} hold={hold} />
            ) : (
              <h1 className="a-h1">
                <span className="w-bl">Z CV wychodzi</span>
                <span className="w-bl" style={{ animationDelay: "60ms" }}>
                  <Pill text={role} hold={hold} />
                </span>
              </h1>
            )}
            {app ? (
              <p className="w-fade a-lede c-st" style={{ margin: "20px 0 0", maxWidth: 560, fontSize: 17, lineHeight: 1.55, color: "#B5B0A6", animationDelay: "160ms" }}>
                <span className="r">
                  <Line>Z tym CV porównujemy każdą ofertę: stąd oceny i braki.</Line>
                  <Line>Czytamy je regułami, bez AI, i pokazujemy, skąd co wiemy.</Line>
                </span>
                <span className="u">
                  <Line>Czytamy nowe CV tymi samymi regułami.</Line>
                  <Line>Poprzednie zostaje, dopóki nie zapiszesz nowego.</Line>
                </span>
                <span className="n">
                  <Line>Porównaliśmy je z poprzednim, różnice są niżej.</Line>
                  <Line>Oceny ofert przeliczymy dopiero, gdy je zapiszesz.</Line>
                </span>
              </p>
            ) : (
              <p className="w-fade" style={{ margin: "20px 0 0", maxWidth: 560, fontSize: 17, lineHeight: 1.55, color: "#B5B0A6", textWrap: "balance", animationDelay: "160ms" }}>
                Czytamy je regułami, bez AI. Każdy wynik ma swoje miejsce w CV, a wszystko poprawisz, zanim pójdziesz dalej.
              </p>
            )}
          </section>

          <div className="a-work w-fade" style={{ marginTop: 44, animationDelay: "220ms" }}>
            <Sheet
              fileText={sending ? `${newName} · wgrywam` : two ? `${newName} · ${cv.file.pages}` : `${stored.file.name} · ${stored.file.pages}`}
              head={cv.head}
              paper={cv.paper}
              marks={{ sections: done || step >= 1, tech: done || step >= 2, dates: done || step >= 3, level: done || step >= 4, lang: done || step >= 5 }}
              hover={hover}
              picks={app ? searched : picks}
              fresh={fresh}
              freshOf={diff.fresh}
              confirmed={confirmed}
              percent={shown}
              barOn={busy}
              scanning={!done}
              beam={percent}
              sending={sending}
              swap={reading.swap}
            />

            <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
              <Rules
                rules={cv.rules}
                t={t}
                done={done}
                busy={busy}
                busyText={app ? (sending ? "Wgrywam nowe CV" : "Czytam nowe CV") : "Czytam CV"}
                percent={shown}
                doneText={app ? (two ? newName : stored.file.name) : `Przeczytane w ${TOTAL_TEXT}`}
                open={rulesOpen}
                onToggle={() => setRulesOpen((v) => !v)}
                onReplay={app ? undefined : replay}
                sub={
                  app
                    ? {
                        rest: `W aplikacji od ${stored.file.since} · ${stored.file.pages} · przeczytane w ${TOTAL_TEXT}`,
                        busy: two ? `${newName} · ${cv.file.pages}` : newName,
                        fresh: `${newer ? newer.reading.file.pages : stored.file.pages} · przeczytane w ${TOTAL_TEXT}`,
                      }
                    : undefined
                }
              />

              {app || done ? (
                <div className={`c-res${app && busy ? " dim" : ""}`}>
                  {app ? <Diff open={fresh} since={stored.file.since} diff={diff} onHover={setHover} /> : null}
                  <Profile profile={said.profile} years={years} roleSource={app ? roleSourceOf(said.profile) : "trafią do wyszukiwania"} onHover={setHover} />
                  <Technologies
                    app={app}
                    skills={skills}
                    picks={app ? searched : picks}
                    onPick={pick}
                    fresh={fresh}
                    freshOf={diff.fresh}
                    unsure={unsure}
                    maxMonths={said.maxMonths}
                    open={open}
                    onOpen={setOpen}
                    all={all}
                    onAll={() => setAll((v) => !v)}
                    onHover={setHover}
                  />
                  <Learning items={said.learning} />
                  <Unknown items={said.unknown} />
                  {app && phase === "rest" ? <Gaps gaps={gaps} /> : null}
                  <Confirm app={app} checks={said.checks} on={checks} onToggle={toggle} onHover={setHover} />
                  <Beyond items={said.beyond} />
                  {app ? <Missing /> : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {app ? (
          <>
            <input ref={picker} type="file" hidden accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={onFile} />
            <AppFoot file={newName} busyText={lastBusy.current} problem={problem} onUpload={() => picker.current?.click()} onKeep={keep} onSave={save} />
          </>
        ) : (
          <StartFoot picked={stored.skills.filter((s) => picks[s.name]).map((s) => s.name)} />
        )}
      </main>
    </Page>
  );
}

/** One sentence of the lede on a line of its own, balanced */
function Line({ children }: { children: React.ReactNode }) {
  return <span style={{ display: "block", textWrap: "balance" }}>{children}</span>;
}
