import { useRef } from "react";
import { Link, NavLink } from "react-router";

import { useAccount } from "@/account";

/** Where the app's places live. One list, so the header and the links between views cannot drift apart */
export const PATHS = {
  gate: "/wejscie",
  welcome: "/start",
  analysis: "/analiza",
  requirements: "/wymagania",
  search: "/szukanie",
  offers: "/",
  applications: "/aplikacje",
  myRequirements: "/moje-wymagania",
  cv: "/cv",
  searchAgain: "/szukanie-ponowne",
} as const;

const NAV = [
  { to: PATHS.offers, label: "Oferty" },
  { to: PATHS.applications, label: "Aplikacje" },
  { to: PATHS.myRequirements, label: "Wymagania" },
  { to: PATHS.cv, label: "CV" },
];

const STEPS = ["Twoje CV", "Analiza", "Wymagania", "Oferty"];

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
 * The page every view sits in: the background (dots that turn cobalt near the pointer, a quiet aurora), the header, the footer.
 * A view renders its <main> content as children; anything that must cover the page (a dialog) can be a child too.
 */
export function Page({ mode, className, fit = mode === "app", children }: PageProps) {
  // The signed-in address, on the right of the header; the gate shows none
  const account = useAccount()?.email ?? "";
  const dots = useRef<HTMLDivElement>(null);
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
  const home = app ? PATHS.offers : mode === "gate" ? PATHS.gate : PATHS.welcome;
  return (
    <div className={`page${app ? " app" : ""}${fit ? " fit" : ""}${className ? ` ${className}` : ""}`} onPointerMove={onMove} onPointerLeave={onLeave}>
      <div className="w-aur" aria-hidden="true">
        <i className="a1" />
        <i className="a2" />
        <i className="a3" />
      </div>
      <div className="w-dots" aria-hidden="true" ref={dots}>
        <span className="w-dots-on" />
      </div>

      <header style={{ position: "relative", borderBottom: "1px solid #2B2924" }}>
        <div className={`w-wrap w-top${app ? " has-nav" : ""}`}>
          <Link to={home} className="w-f logo" aria-label={app ? "rpjob, lista ofert" : mode === "gate" ? "rpjob" : "rpjob, strona główna"}>
            <span>rp</span>
            <span className="logo-job">job</span>
          </Link>
          {app ? (
            <nav className="o-nv" aria-label="Główne">
              {NAV.map((n) => (
                <NavLink key={n.to} to={n.to} end className="w-f">
                  {n.label}
                </NavLink>
              ))}
            </nav>
          ) : null}
          {mode !== "gate" ? (
            <button type="button" className="w-acc w-f account" aria-label={`Konto: ${account}`}>
              <span className="w-acc-n w-mono">{account}</span>
              <span className="w-av">{account.charAt(0).toUpperCase()}</span>
            </button>
          ) : null}
        </div>
      </header>

      {children}

      <footer style={{ position: "relative", borderTop: "1px solid #2B2924" }}>
        <div className="w-wrap w-top w-foot">
          <span style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span aria-hidden="true" className="logo logo-quiet">
              <span>rp</span>
              <span className="logo-job">job</span>
            </span>
            <span className="w-mono foot-note">Prywatnie, na zaproszenie.</span>
          </span>
          <span className="w-mono foot-note">© 2026</span>
        </div>
      </footer>
    </div>
  );
}

/** The four steps of the first run, under the header: done ones ticked, the current one with its rule drawn and a beacon */
export function StepsBar({ at }: { at: 1 | 2 | 3 | 4 }) {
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
            <span className="w-mono" style={{ fontSize: 12.5, fontWeight: 400 }}>{`0${n}`}</span>
            <span className="tt">{name}</span>
            {state === "done" ? <Tick size={13} label="gotowe" /> : null}
            {state === "on" ? <span className="w-beacon" aria-hidden="true" style={{ marginLeft: 3 }} /> : null}
          </li>
        );
      })}
    </ol>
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
