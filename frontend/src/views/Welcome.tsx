import "./welcome/welcome.css";

import { useEffect, useState } from "react";

import { NBSP } from "@/ui/format";
import { Page } from "@/ui/Shell";
import { Pill } from "@/ui/Title";

import { type Note, NOTES, ROLE_MS, ROLES } from "./welcome/data";
import { Sheet, useUpload } from "./welcome/Sheet";
import { Steps } from "./welcome/Steps";

/** The role in the title's pill: the next one every 2.6 s */
function useRole(): string {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setAt((i) => (i + 1) % ROLES.length), ROLE_MS);
    return () => window.clearInterval(t);
  }, []);
  return ROLES[at];
}

/** The title kept from the old app: line one drops in word by word out of a blur, line two is "jako" and the rotating role */
function Hero() {
  const role = useRole();
  return (
    <section className="w-hero" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 60, textAlign: "center" }}>
      <h1 className="w-h1">
        <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "center" }}>
          <span className="w-sr">Twoja następna praca</span>
          <span style={{ display: "inline-flex" }}>
            <span aria-hidden="true" className="w-bt">{`Twoja${NBSP}`}</span>
          </span>
          <span style={{ display: "inline-flex" }}>
            <span aria-hidden="true" className="w-bt w-grad" style={{ animationDelay: "90ms" }}>{`następna${NBSP}`}</span>
          </span>
          <span style={{ display: "inline-flex" }}>
            <span aria-hidden="true" className="w-bt w-grad" style={{ animationDelay: "180ms" }}>
              praca
            </span>
          </span>
        </span>
        <span className="w-l2">
          <span className="w-bl" style={{ animationDelay: "330ms" }}>
            jako
          </span>
          <span className="w-bl" style={{ animationDelay: "420ms" }}>
            <Pill text={role} announce={false} />
          </span>
        </span>
      </h1>
      <p className="w-fade w-lede" style={{ margin: "26px 0 0", maxWidth: 540, fontSize: 18, lineHeight: 1.55, color: "#B5B0A6", textWrap: "balance", animationDelay: "700ms" }}>
        Wgraj CV, a poszukamy ofert, które naprawdę do Ciebie pasują.
      </p>
    </section>
  );
}

/** A note in the margin of the sheet; its short rule points at the sheet's own rule */
function MarginNote({ note, side }: { note: Note; side: "w-nl" | "w-nr" }) {
  return (
    <aside className={`w-note ${side}`} aria-labelledby={note.id}>
      <span className="w-lead" aria-hidden="true" />
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 id={note.id} style={{ margin: 0, fontSize: 15, lineHeight: "20px", fontWeight: 600, color: "#EFECE5" }}>
          {note.title}
        </h2>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4, fontSize: 14.5, lineHeight: 1.5, color: "#B5B0A6" }}>
          {note.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p style={{ margin: "2px 0 0", fontSize: 13, lineHeight: 1.5, color: "#8C877D" }}>{note.foot}</p>
      </div>
    </aside>
  );
}

/** Step 01 of the first run: the title, the sheet the CV is dropped on, two notes beside it, the four steps */
export default function Welcome() {
  const [up, take] = useUpload();
  return (
    <Page mode="start" className="w-welcome">
      <main>
        <div className="w-wrap">
          <Hero />
          <div className="w-stage w-fade" style={{ marginTop: 44, animationDelay: "820ms" }}>
            <Sheet up={up} take={take} />
            <MarginNote note={NOTES.left} side="w-nl" />
            <MarginNote note={NOTES.right} side="w-nr" />
          </div>
          <Steps cvIn={up.phase === "done"} />
        </div>
      </main>
    </Page>
  );
}
