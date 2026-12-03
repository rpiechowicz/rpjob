import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";

import { useAccount } from "@/account";
import { STEPS as STEP_TEXTS } from "@/views/welcome/data";

import { sinceLoad } from "./continuity";
import { attach } from "./Frame";

/** Where the app's places live. One list, so the header and the links between views cannot drift apart */
export const PATHS = {
  gate: "/login",
  welcome: "/start",
  analysis: "/analysis",
  requirements: "/requirements",
  search: "/search",
  offers: "/",
  applications: "/applications",
  myRequirements: "/my-requirements",
  cv: "/cv",
  searchAgain: "/search-again",
  account: "/account",
} as const;

/** One offer's own address: the list with that offer open, so it can be bookmarked or sent on */
export const offerPath = (id: number) => `/offers/${id}`;
/** Where the guard keeps an offer's address asked for before signing in (sessionStorage), for the offers to open it afterwards */
export const AFTER_SIGN_IN = "rpjob.after";
/** The addresses the app had while its paths were Polish: old bookmarks and invitations already sent still lead in */
export const OLD_PATHS: [from: string, to: string][] = [
  ["/wejscie", PATHS.gate],
  ["/analiza", PATHS.analysis],
  ["/wymagania", PATHS.requirements],
  ["/szukanie", PATHS.search],
  ["/aplikacje", PATHS.applications],
  ["/moje-wymagania", PATHS.myRequirements],
  ["/szukanie-ponowne", PATHS.searchAgain],
  ["/konto", PATHS.account],
];

// The app's places, as the rail shows them: an icon each (24 px grid, drawn with a stroke), its name beside it on hover
const NAV = [
  { to: PATHS.offers, label: "Oferty", icon: "M4 8h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M3 13h18" },
  { to: PATHS.applications, label: "Aplikacje", icon: "M22 2 11 13 M22 2l-7 20-4-9-9-4 20-7Z" },
  { to: PATHS.myRequirements, label: "Wymagania", icon: "M4 6h9 M17 6h3 M13 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M4 12h3 M11 12h9 M7 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M4 18h10 M18 18h2 M14 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z" },
  { to: PATHS.cv, label: "CV", icon: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z M14 3v5h5 M9 13h6 M9 17h4" },
];

const STEPS = ["Twoje CV", "Analiza", "Wymagania", "Oferty"];

// Going from one of the app's places to another must read as one page (the owner, 2026-12-01: "to powinno być jak SPA, bo za
// dużo rzeczy się przełącza"). Every view draws its own Page, so the frame remembers here what it last showed: whether the
// app's frame is on screen already (then nothing of it makes an entrance again), and where the rail's mark was (it slides from there)
let framed = false;
let markAt = -1;

type PageProps = {
  /** "app": the header carries the navigation. "start": the first run (no navigation; its views show the steps themselves). "gate": the mark only */
  mode: "app" | "start" | "gate";
  /** Classes of the view's state on the page's root (the boards hang their states there: is-open, dirty, has-ask…) */
  className?: string;
  /** Fit the window on a desktop: the page does not scroll, the work area's columns do. The app's views do by default */
  fit?: boolean;
  children: React.ReactNode;
};

/**
 * The page every view sits in: the background (dots that turn cobalt near the pointer, a quiet aurora) and the header.
 * No footer (the owner, 2026-12-01: "usuń footer z całej aplikacji").
 * A view renders its <main> content as children; anything that must cover the page (a dialog) can be a child too.
 */
export function Page({ mode, className, fit = mode === "app", children }: PageProps) {
  // The signed-in address, on the right of the header; the gate shows none
  const account = useAccount()?.email ?? "";
  const dots = useRef<HTMLDivElement>(null);
  // The aurora drifts on the page's clock, so it does not jump back to its start when one view gives way to the next
  const [drift] = useState(() => ({ animationDelay: sinceLoad() }));
  const raf = useRef(0);
  const at = useRef<[number, number]>([0, 0]);
  const onMove = (e: React.PointerEvent) => {
    at.current = [e.clientX, e.clientY];
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const el = dots.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${at.current[0] - box.left}px`);
      el.style.setProperty("--my", `${at.current[1] - box.top}px`);
      el.style.setProperty("--on", "1");
    });
  };
  const onLeave = () => dots.current?.style.setProperty("--on", "0");
  const app = mode === "app";
  const { pathname } = useLocation();
  // An offer's own address is the offers' place too
  const place = NAV.findIndex((n) => n.to === pathname || (n.to === PATHS.offers && pathname.startsWith("/offers/")));
  const [carry] = useState(() => {
    const was = { on: app && framed, from: markAt };
    framed = app;
    markAt = app ? place : -1;
    return was;
  });
  const slide = carry.on && place >= 0 && carry.from >= 0 && carry.from !== place;
  // The frame under every view (ui/Frame.tsx) keeps the background and the glass of the columns from one view to the next
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => attach(root.current!), []);
  const home = app ? PATHS.offers : mode === "gate" ? PATHS.gate : PATHS.welcome;
  return (
    <div ref={root} className={`page${app ? " app" : " pre"}${carry.on ? " spa" : ""}${fit ? " fit" : ""}${className ? ` ${className}` : ""}`} onPointerMove={onMove} onPointerLeave={onLeave}>
      <div className="w-aur" aria-hidden="true">
        <i className="a1" style={drift} />
        <i className="a2" style={drift} />
        <i className="a3" style={drift} />
      </div>
      <div className="w-dots" aria-hidden="true" ref={dots}>
        <span className="w-dots-on" />
      </div>
      <header style={{ position: "relative" }}>
        <div className="w-wrap w-top">
          <Link to={home} className="w-f logo" aria-label={app ? "rpjob, lista ofert" : mode === "gate" ? "rpjob" : "rpjob, strona główna"}>
            <span>rp</span>
            <span className="logo-job">job</span>
          </Link>
          {mode !== "gate" ? (
            <Link to={PATHS.account} className="w-acc w-f account" aria-label={`Konto: ${account}`}>
              <span className="w-av">{account.charAt(0).toUpperCase()}</span>
            </Link>
          ) : null}
        </div>
      </header>

      {/* The menu is a rail of icons down the window's left edge (the owner, 2026-12-01: "menu po lewej stronie jako takie
          wiszące, na samych ikonach"; "chcę jak najwięcej przestrzeni od góry"; of the variant with no header: "podoba mi się
          z A ten bar"). On a desktop the app has no header: the mark floats over the rail and the account under it, each on its own (the owner, of one
          bar from top to bottom: "to menu takie rozciągnięte średnio wygląda… podziel to jakoś").
          In one column the header stays, and the rail is a row of tabs under it. */}
      {/* Outside the app (the gate, the first steps) the rail is only the mark and the account, in the same corners, so no view
          has a header on a desktop (the owner, 2026-12-01: "ten header usuń, nie mamy go nigdzie") */}
      {
        <nav className={`rail${app ? "" : ` bare${bareSeen ? " kept" : ""}`}`} aria-label={app ? "Główne" : "rpjob"} ref={() => { if (!app) bareSeen = true; }}>
          <Link to={home} className="w-f rail-logo" aria-label={app ? "rpjob, lista ofert" : "rpjob"}>
            <span>rp</span>
            <i>job</i>
          </Link>
          {app ? (
          <div className="rail-nav">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to === PATHS.offers && pathname.startsWith("/offers/") ? pathname : n.to}
              end
              // On the offers already: the address names the open offer (the view writes it itself), so the link must not put an older one back
              onClick={n.to === PATHS.offers && place === 0 ? (e) => e.preventDefault() : undefined}
              className={`w-f${slide ? " slide" : ""}`} aria-label={n.label} style={slide ? ({ "--from": carry.from - place } as React.CSSProperties) : undefined}>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={n.icon} />
              </svg>
              <span className="rail-n">{n.label}</span>
            </NavLink>
          ))}
          </div>
          ) : null}
          {mode !== "gate" ? (
          <NavLink to={PATHS.account} end className="w-f rail-acc" aria-label={`Konto: ${account}`}>
            <span className="w-av">{account.charAt(0).toUpperCase()}</span>
            <span className="rail-n">Konto</span>
          </NavLink>
          ) : null}
        </nav>
      }

      {children}
    </div>
  );
}

/** The four steps of the first run, under the header: done ones ticked, the current one with its rule drawn and a beacon */
export function StepsBar({ at }: { at: 1 | 2 | 3 | 4 }) {
  return (
    <>
      <StepsRail at={at} />
      <StepsBarLine at={at} />
    </>
  );
}

function StepsBarLine({ at }: { at: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="a-steps" aria-label="Cztery kroki do pierwszych ofert" style={{ marginTop: 28 }}>
      {STEPS.map((name, i) => {
        const n = i + 1;
        const state = n < at ? "done" : n === at ? "on" : "";
        return (
          <li key={name} className={`a-step ${state}`} aria-current={n === at ? "step" : undefined}>
            <span className="a-sr2" aria-hidden="true">
              <span className="a-sf" />
            </span>
            <span className="w-mono" style={{ fontSize: 13, fontWeight: 400 }}>{`0${n}`}</span>
            <span className="tt">{name}</span>
            {state === "done" ? <Tick size={13} label="gotowe" /> : null}
            {state === "on" ? <span className="w-beacon" aria-hidden="true" style={{ marginLeft: 3 }} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

// The bare rail (mark and account) was drawn before: the next view does not bring it in again
let bareSeen = false;

// The rail of steps is one thing across the first views, though each of them draws its own: it comes in once, and from then
// on only its progress moves, from the step it last showed
let railAt = 0;

/**
 * The four steps at the right edge of a wide window, hanging at mid-height as the menu does at the left (the owner,
 * 2026-12-01: "na dole tego nikt nie widzi, może daj to po prawej stronie jak nasze menu"). The step you are on says what
 * happens in it. Narrower windows keep the steps in the page (`.w-steps`, `.a-steps`); the rules for both are in ui/base.css.
 */
export function StepsRail({ at }: { at: 1 | 2 | 3 | 4 }) {
  const [first] = useState(() => railAt === 0);
  const [shown, setShown] = useState(() => railAt || at);
  useEffect(() => {
    railAt = at;
    setShown(at);
  }, [at]);
  return (
    <aside className={`s-rail${first ? " in" : ""}`} aria-label="Cztery kroki do pierwszych ofert">
      {/* Variant D of design/variants/steps.html (the owner, 2026-12-01: "pokaż opcję D"): no box, a line down the edge with
          a dot per step, the names set against it; the step you are on is larger and says what happens in it */}
      <ol>
        {STEP_TEXTS.map((step, i) => {
          const n = i + 1;
          const state = n < shown ? "done" : n === shown ? "on" : "";
          return (
            <li key={step.n} className={`s-step ${state}`} aria-current={n === shown ? "step" : undefined}>
              <span className="s-n w-mono">
                {step.n}
                {state === "on" ? " · teraz" : state === "done" ? " · gotowe" : ""}
              </span>
              <span className="s-t">{step.title}</span>
              <span className="s-x">
                <span>{step.text}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

/** The green tick that says "done" */
export function Tick({ size = 13, label, color = "#7CCFA4" }: { size?: number; label?: string; color?: string }) {
  return (
    <svg role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** The arrow of a primary button; it nudges right on hover (class w-arr) */
export function Arrow({ size = 17 }: { size?: number }) {
  return (
    <svg className="w-arr" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}
