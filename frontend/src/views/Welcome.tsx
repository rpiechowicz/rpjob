import "./welcome/welcome.css";

import { useState } from "react";

import { arrivedFromGate, sinceLoad, useTurn } from "@/ui/continuity";
import { NBSP } from "@/ui/format";
import { Page, StepsRail } from "@/ui/Shell";
import { Pill } from "@/ui/Title";

import { type Note, NOTES, ROLE_MS, ROLES } from "./welcome/data";
import { Sheet, useUpload } from "./welcome/Sheet";
import { Steps } from "./welcome/Steps";

/** The role in the title's pill: the next one every 2.6 s, on the page's clock (the gate shows the same one) */
function useRole(): string {
  return ROLES[useTurn(ROLES.length, ROLE_MS)];
}

/** The title kept from the old app: line one drops in word by word out of a blur, line two is "jako" and the rotating role */
function Hero() {
  const role = useRole();
  // The gradient of the title runs on the page's clock, like the role
  const [sheen] = useState(sinceLoad);
  return (
    <section className="w-hero" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 60, textAlign: "center" }}>
      <h1 className="w-h1">
        <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "center" }}>
          <span className="w-sr">Twoja następna praca</span>
          <span style={{ display: "inline-flex" }}>
            <span aria-hidden="true" className="w-bt">{`Twoja${NBSP}`}</span>
          </span>
          <span style={{ display: "inline-flex" }}>
            <span aria-hidden="true" className="w-bt w-grad" style={{ animationDelay: `50ms, 50ms, ${sheen}` }}>{`następna${NBSP}`}</span>
          </span>
          <span style={{ display: "inline-flex" }}>
            <span aria-hidden="true" className="w-bt w-grad" style={{ animationDelay: `100ms, 100ms, ${sheen}` }}>
              praca
            </span>
          </span>
        </span>
        <span className="w-l2">
          <span className="w-bl" style={{ animationDelay: "170ms" }}>
            jako
          </span>
          <span className="w-bl" style={{ animationDelay: "230ms" }}>
            <Pill text={role} announce={false} />
          </span>
        </span>
      </h1>
      {/* Two lines, as at the gate, so the sheet under them stands where the gate's stood */}
      <p className="w-fade w-lede" style={{ margin: "26px 0 0", maxWidth: 560, fontSize: 18, lineHeight: 1.55, color: "#B5B0A6", animationDelay: "320ms" }}>
        <span style={{ display: "block", textWrap: "balance" }}>Wgraj CV, a poszukamy ofert,</span>
        <span style={{ display: "block", textWrap: "balance" }}>które naprawdę do Ciebie pasują.</span>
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
  // Straight from the gate: the title, the background and the sheet's outline are already there and stay as they are;
  // only what is new comes in (the sheet's content, the notes, the steps, the account in the header)
  const [cont] = useState(arrivedFromGate);
  return (
    <Page mode="start" className={`w-welcome${cont ? " w-cont" : ""}`}>
      <main>
        <div className="w-wrap">
          <Hero />
          <div className="w-stage w-fade" style={{ marginTop: 44, animationDelay: "400ms" }}>
            <Sheet up={up} take={take} />
            <MarginNote note={NOTES.left} side="w-nl" />
            <MarginNote note={NOTES.right} side="w-nr" />
          </div>
          <Steps cvIn={up.phase === "done"} />
          <StepsRail at={up.phase === "done" ? 2 : 1} />
        </div>
      </main>
    </Page>
  );
}
