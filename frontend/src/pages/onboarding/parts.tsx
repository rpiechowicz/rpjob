import { Link } from "react-router";

import Stepper, { Step } from "@/components/bits/Stepper";

const STEPS = ["Twoje CV", "Analiza", "Wymagania", "Oferty"];

/** The header of the first visit: the logo and the account, nothing to wander off to */
export function OnboardingHeader() {
  return (
    <header className="ob-top">
      <div className="ob-top-in">
        <Link to="/" className="ob-logo" aria-label="rpjob, strona główna">
          <i />
          <span>rpjob</span>
        </Link>
        <span className="ob-avatar" aria-label="Twoje konto">
          RP
        </span>
      </div>
    </header>
  );
}

/**
 * The four steps of the first visit (React Bits Stepper, driven from outside): the steps done get
 * a check and a filled line, the current one a dot. Styled as on the canvas in onboarding.css.
 */
export function FlowSteps({ current }: { current: number }) {
  return (
    <Stepper step={current} showFooter={false} frame={false} disableStepIndicators transition="none" width="100%" accentColor="#4460F0" className="rp-steps">
      {STEPS.map((title, i) => (
        <Step key={title} title={title} icon={i + 1 === current ? <span className="rp-steps__dot" /> : undefined} />
      ))}
    </Stepper>
  );
}

export function Arrow({ size = 17 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

export function Tick({ size = 13, stroke = 3 }: { size?: number; stroke?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}
