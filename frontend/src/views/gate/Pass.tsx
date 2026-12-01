import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";

import { getAccount, signOut } from "@/account";
import { leaveGate, sheetShape, useSheetWidth } from "@/ui/continuity";
import { Arrow, PATHS } from "@/ui/Shell";

import { checkCode, CODE_LEN, LIFE_S, RESEND_S, sendCode, type Trouble } from "./data";

// The least time each "working" state stays on screen, so that none flashes by. Short (the owner, 2026-12-01:
// "dopracuj czas animacji, aby działało to płynniej i szybciej"): long enough for the light to start round the sheet
const SEND_MS = 420;
const CHECK_MS = 460;


const CAP: React.CSSProperties = { fontSize: 11.5, lineHeight: "12px", letterSpacing: "0.06em", color: "#8C877D" };
const INNER: React.CSSProperties = { position: "absolute", inset: 0, boxSizing: "border-box", display: "flex", flexDirection: "column", padding: "17px 18px 8px", textAlign: "left" };
const HEAD: React.CSSProperties = { marginTop: 44, display: "flex", flexDirection: "column", gap: 6 };
const TITLE: React.CSSProperties = { fontSize: 17, lineHeight: "22px", fontWeight: 600, letterSpacing: "-0.01em", color: "#EFECE5" };
const SUB: React.CSSProperties = { fontSize: 12, lineHeight: "16px", color: "#B5B0A6", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const FOOT: React.CSSProperties = { marginTop: "auto", display: "flex", flexDirection: "column", gap: 2 };
const SMALL: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "center", height: 40, fontSize: 11.5, lineHeight: 1.2, color: "#8C877D" };
const DARK_BTN: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", boxSizing: "border-box", width: "100%", height: 46, padding: "0 14px 0 16px", borderRadius: 10, background: "#15140F", color: "#F1EEE6", fontSize: 15, fontWeight: 600, textDecoration: "none" };

function clock(s: number): string {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${s % 60 < 10 ? "0" : ""}${s % 60}`;
}

function least(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

type Flow = {
  step: "email" | "code" | "done";
  /** The way the step came in: forwards from the right, back from the left */
  back: boolean;
  /** Counts the step changes; its parity picks the keyframes, so the entrance runs again */
  stepSeq: number;
  email: string;
  emailErr: boolean;
  sending: boolean;
  code: string;
  checking: boolean;
  /** Wrong codes in a row, and how many times the field has shaken */
  wrong: number;
  shake: number;
  sentAt: number;
  now: number;
  /** True after "Wyślij nowy kod", so the wait says a code has just gone out */
  again: boolean;
  /** The last call did not go through: too many tries for now, or no way to the server */
  trouble: Trouble;
};

const START: Flow = { step: "email", back: false, stepSeq: 0, email: "", emailErr: false, sending: false, code: "", checking: false, wrong: 0, shake: 0, sentAt: 0, now: 0, again: false, trouble: "" };

const TROUBLE: Record<Trouble, string> = {
  "": "",
  address: "To nie wygląda na adres e-mail.",
  busy: "Za dużo prób naraz. Spróbuj ponownie za jakiś czas.",
  offline: "Nie udało się połączyć. Spróbuj jeszcze raz.",
};

type PassProps = {
  /** A living invitation: the same pass makes the account */
  invite: boolean;
  /** An invitation that expired or was used: the sheet only says so */
  broken: boolean;
  /** The invitation's last day */
  until: string;
  /** The invitation's token: it goes with the address, so the code is mailed to someone without an account yet */
  token: string;
  /** The address the invitation was made for, when it was made for one: the field starts with it */
  email: string;
};

/** The sheet as a pass: an address, then the six-digit code from the mail, then the paper that lets you in */
export function Pass({ invite, broken, until, token, email: invited }: PassProps) {
  const [st, setSt] = useState<Flow>(() => ({ ...START, email: invited }));
  const emailEl = useRef<HTMLInputElement>(null);
  const codeEl = useRef<HTMLInputElement>(null);
  // Which field takes the focus once the next step is on screen
  const focusNext = useRef<"email" | "code" | null>(null);
  // Each call gets a number; an answer that comes after "Zmień adres" (or after leaving) is dropped
  const run = useRef(0);
  const navigate = useNavigate();
  const W = useSheetWidth();
  const shape = sheetShape(W);
  const OUTLINE = shape.outline;
  // A step of the code field: a slot and the gap after it, px (six slots and five 6 px gaps between the sheet's 18 px margins)
  const PITCH = (W - 30) / 6;

  useEffect(() => {
    const want = focusNext.current;
    const el = want === "code" ? codeEl.current : want === "email" ? emailEl.current : null;
    if (!el) return;
    focusNext.current = null;
    el.focus();
  });

  // The clocks of the code step: how long the code still works, when a new one can be asked for
  useEffect(() => {
    if (st.step !== "code") return;
    const tick = setInterval(() => setSt((s) => ({ ...s, now: Date.now() })), 1000);
    return () => clearInterval(tick);
  }, [st.step]);

  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  // The address goes off; the code step comes when the mail is on its way, never sooner than a second
  const send = async () => {
    if (st.sending) return;
    const email = st.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setSt((s) => ({ ...s, emailErr: true }));
      emailEl.current?.focus();
      return;
    }
    setSt((s) => ({ ...s, sending: true, email, trouble: "" }));
    const id = ++run.current;
    const [trouble] = await Promise.all([sendCode(email, token), least(SEND_MS)]);
    if (run.current !== id) return;
    if (trouble) {
      focusNext.current = "email";
      setSt((s) => ({ ...s, sending: false, emailErr: trouble === "address", trouble }));
      return;
    }
    focusNext.current = "code";
    setSt((s) => ({ ...s, sending: false, step: "code", back: false, stepSeq: s.stepSeq + 1, code: "", wrong: 0, shake: 0, sentAt: Date.now(), now: Date.now(), again: false }));
  };

  const check = async (code: string) => {
    setSt((s) => ({ ...s, checking: true, trouble: "" }));
    const id = ++run.current;
    // The account of this address opens (an invited address gets a new, empty one), with everything that is its own
    const [answer] = await Promise.all([checkCode(st.email, code), least(CHECK_MS)]);
    if (run.current !== id) {
      // "Zmień adres" was said while the code was on its way: nobody stays signed in behind the sheet's back
      if (answer === "in") signOut();
      return;
    }
    if (answer === "in") {
      // Someone let in for the first time has no CV yet, and nothing to choose here: Welcome carries on from this sheet,
      // with no page in between. An account with a CV gets the paper that leads to its offers
      if (!getAccount()?.cv) {
        leaveGate();
        void navigate(PATHS.welcome);
        return;
      }
      setSt((s) => ({ ...s, checking: false, step: "done" }));
      return;
    }
    focusNext.current = "code";
    if (answer === "wrong") setSt((s) => ({ ...s, checking: false, code: "", wrong: s.wrong + 1, shake: s.shake + 1 }));
    else setSt((s) => ({ ...s, checking: false, code: "", trouble: answer }));
  };

  const onCode = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (st.checking) return;
    const code = e.target.value.replace(/\D/g, "").slice(0, CODE_LEN);
    setSt((s) => ({ ...s, code, wrong: code ? 0 : s.wrong, trouble: code ? "" : s.trouble }));
    if (code.length === CODE_LEN) void check(code);
  };

  const enter = () => {
    if (st.code.length === CODE_LEN && !st.checking) void check(st.code);
    else codeEl.current?.focus();
  };

  const resend = () => {
    const id = run.current;
    void sendCode(st.email, token).then((trouble) => {
      if (trouble && run.current === id) setSt((s) => ({ ...s, trouble }));
    });
    focusNext.current = "code";
    setSt((s) => ({ ...s, sentAt: Date.now(), now: Date.now(), code: "", wrong: 0, again: true, trouble: "" }));
  };

  const change = () => {
    run.current++;
    // "To nie ten adres", said when already let in, closes that account again
    if (st.step === "done") signOut();
    focusNext.current = "email";
    setSt((s) => ({ ...s, step: "email", back: true, stepSeq: s.stepSeq + 1, checking: false, code: "", wrong: 0, shake: 0, trouble: "" }));
  };

  const step = broken ? "broken" : st.step;
  const gone = st.sentAt ? (st.now - st.sentAt) / 1000 : 0;
  const life = LIFE_S - gone;
  const wait = RESEND_S - gone;
  const dead = life <= 0;
  const bad = st.wrong > 0 || dead || !!st.trouble;
  const error = broken || (step === "code" && bad) || (step === "email" && (st.emailErr || !!st.trouble));
  const stepAnim = !st.stepSeq ? "none" : `${st.back ? "gBack" : "gFwd"}${st.stepSeq % 2 ? "A" : "B"}`;
  const cap = invite ? "ZAPROSZENIE" : "WEJŚCIE";

  return (
    <div className={`w-sw form${step === "done" ? " done" : ""}${error ? " error" : ""}`} style={{ "--sw": `${W}px`, "--pitch": `${PITCH}px` } as React.CSSProperties}>
      <svg className="w-sl" aria-hidden="true" width={W} height="385" viewBox={`0 0 ${W} 385`} fill="none">
        <path className="o" d={OUTLINE} />
        <path className="f" d={shape.fold} />
      </svg>
      {st.sending || st.checking ? (
        <svg className="w-star" aria-hidden="true" width={W} height="385" viewBox={`0 0 ${W} 385`} fill="none">
          <path className="t3" pathLength="100" d={OUTLINE} />
          <path className="t2" pathLength="100" d={OUTLINE} />
          <path className="t1" pathLength="100" d={OUTLINE} />
        </svg>
      ) : null}

      {step === "email" ? (
        <div role="group" aria-labelledby="g-t1" style={INNER}>
          <span className="w-mono" style={CAP}>
            {cap}
          </span>
          <div className="g-step" style={{ display: "flex", flexDirection: "column", flex: "1 1 auto", animationName: stepAnim }}>
            <span style={HEAD}>
              <span id="g-t1" style={TITLE}>
                {invite ? "Załóż konto" : "Zaloguj się"}
              </span>
              <span className="w-mono" style={SUB}>
                {invite ? `ważne do ${until}, działa raz` : "kodem z maila, bez hasła"}
              </span>
            </span>
            <span className="w-rule" style={{ display: "block", flex: "none", height: 1, marginTop: 18, background: "#3A3731" }} />
            <label className="g-lab" htmlFor="g-email" style={{ marginTop: 16 }}>
              <span>Adres e-mail</span>
            </label>
            <input
              id="g-email"
              className={`g-in${st.emailErr ? " bad" : ""}`}
              type="email"
              inputMode="email"
              autoComplete="email"
              spellCheck={false}
              placeholder="ty@example.com"
              value={st.email}
              aria-describedby="g-e1"
              readOnly={st.sending}
              onChange={(e) => {
                const email = e.target.value;
                setSt((s) => ({ ...s, email, emailErr: false, trouble: "" }));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void send();
              }}
              ref={emailEl}
            />
            <p id="g-e1" className="g-err" role="alert">
              {st.emailErr || st.trouble ? <span>{TROUBLE[st.trouble || "address"]}</span> : null}
            </p>
            <span style={FOOT}>
              <button type="button" className={`g-btn w-f${st.sending ? " work" : ""}`} aria-disabled={st.sending} onClick={() => void send()}>
                {st.sending ? (
                  <span className="w-shiny" role="status">
                    Wysyłam kod…
                  </span>
                ) : (
                  <>
                    <span>Wyślij kod</span>
                    <Arrow />
                  </>
                )}
              </button>
              <span className="w-mono" style={SMALL}>
                Krok 1 z 2 · bez hasła
              </span>
            </span>
          </div>
        </div>
      ) : null}

      {step === "code" ? (
        <div role="group" aria-labelledby="g-t2" style={INNER}>
          <span className="w-mono" style={CAP}>
            {cap}
          </span>
          <div className="g-step" style={{ display: "flex", flexDirection: "column", flex: "1 1 auto", animationName: stepAnim }}>
            <span style={HEAD}>
              <span id="g-t2" style={TITLE}>
                Sprawdź skrzynkę
              </span>
              <span className="w-mono" style={SUB}>
                {st.email}
              </span>
            </span>
            {/* The rule doubles as the code's validity: a bar that shortens over the ten minutes */}
            <span style={{ position: "relative", display: "block", flex: "none", height: 1, marginTop: 18, background: bad ? "#8A6238" : "#3A3731" }}>
              <span className="w-bar" style={{ position: "absolute", left: 0, top: -0.5, height: 2, width: `${Math.max(0, Math.min(100, (life / LIFE_S) * 100))}%`, borderRadius: 1, background: bad ? "#C98A52" : "#F1EEE6" }} />
            </span>
            <label className="g-lab" htmlFor="g-code" style={{ marginTop: 16 }}>
              <span>Kod z maila</span>
              <span className="w-mono" style={{ fontSize: 11.5 }}>
                {dead ? "wygasł" : `ważny ${clock(life)}`}
              </span>
            </label>
            <div className={`g-code${bad ? " bad" : ""}${st.shake ? " shake" : ""}`} style={{ animationName: st.shake ? (st.shake % 2 ? "gShake" : "gShakeB") : "none" }}>
              <input
                id="g-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={CODE_LEN}
                spellCheck={false}
                aria-describedby="g-e2"
                value={st.code}
                readOnly={st.checking}
                onChange={onCode}
                ref={codeEl}
              />
              <span className="g-slots" aria-hidden="true">
                {Array.from({ length: CODE_LEN }, (_, i) => (
                  <i key={i} className={i < st.code.length ? "f" : ""} />
                ))}
              </span>
              <span className={`g-cur${st.code.length < CODE_LEN && !st.checking ? " on" : ""}`} aria-hidden="true" style={{ transform: `translateX(${Math.min(st.code.length, CODE_LEN - 1) * PITCH}px)` }} />
            </div>
            <p id="g-e2" className="g-err" role="alert">
              {bad ? (
                <span>
                  {st.trouble
                    ? TROUBLE[st.trouble]
                    : dead
                      ? "Ten kod już nie działa. Wyślij nowy."
                      : st.wrong >= 3
                        ? "Kod znów się nie zgadza. Wyślij nowy albo sprawdź adres."
                        : "Kod się nie zgadza. Sprawdź go w mailu i wpisz jeszcze raz."}
                </span>
              ) : null}
            </p>
            <span style={FOOT}>
              <button type="button" className={`g-btn w-f${st.checking ? " work" : ""}`} aria-disabled={st.code.length < CODE_LEN || st.checking} onClick={enter}>
                {st.checking ? (
                  <span className="w-shiny" role="status">
                    Sprawdzam…
                  </span>
                ) : (
                  <>
                    <span>Wejdź</span>
                    <Arrow />
                  </>
                )}
              </button>
              <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, height: 40 }}>
                <button type="button" className="g-lnk w-f" disabled={wait > 0 || st.checking} onClick={resend}>
                  {wait > 0 ? `${st.again ? "Wysłany. Kolejny za " : "Nowy kod za "}${clock(wait)}` : "Wyślij nowy kod"}
                </button>
                <button type="button" className="g-lnk w-f" onClick={change}>
                  Zmień adres
                </button>
              </span>
            </span>
          </div>
        </div>
      ) : null}

      {step === "broken" ? (
        <div style={INNER}>
          <span className="w-mono" style={CAP}>
            ZAPROSZENIE
          </span>
          <span role="alert" style={HEAD}>
            <span style={TITLE}>Zaproszenie nie działa</span>
            <span className="w-mono" style={{ fontSize: 12, lineHeight: "16px", color: "#F0A35E" }}>
              wygasło albo było już użyte
            </span>
          </span>
          <span style={{ display: "block", flex: "none", height: 1, marginTop: 18, background: "#8A6238" }} />
          <p style={{ margin: "16px 0 0", fontSize: 13.5, lineHeight: 1.55, color: "#B5B0A6", textWrap: "pretty" }}>Link działa raz i przez 7 dni. Poproś osobę, która Cię zaprosiła, o nowy.</p>
          <span style={FOOT}>
            <Link to={PATHS.gate} className="g-btn w-f" style={{ textDecoration: "none" }}>
              <span>Mam już konto</span>
              <Arrow />
            </Link>
            <span className="w-mono" style={SMALL}>
              logowanie kodem z maila
            </span>
          </span>
        </div>
      ) : null}

      {step === "done" ? (
        <div className="w-rev">
          <div className="w-paper" style={{ clipPath: shape.paper }}>
            <svg aria-hidden="true" width={W} height="385" viewBox={`0 0 ${W} 385`} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              <path d={shape.paperFold} fill="#D9D5CA" />
            </svg>
            <div style={INNER}>
              <span className="w-mono" style={{ ...CAP, color: "#5F5B52" }}>
                KONTO
              </span>
              <div style={HEAD}>
                <span style={{ ...TITLE, fontWeight: 700, color: "#15140F" }}>{invite ? "Konto gotowe" : "Jesteś w środku"}</span>
                <span className="w-mono" style={{ ...SUB, color: "#5F5B52" }}>
                  {st.email}
                </span>
              </div>
              <span style={{ display: "block", height: 1, marginTop: 18, background: "rgba(21,20,15,.16)" }} />
              <div className="w-pin" aria-hidden="true" style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 9 }}>
                <span style={{ display: "block", height: 5, borderRadius: 3, background: "rgba(21,20,15,.09)" }} />
                <span style={{ display: "block", width: "88%", height: 5, borderRadius: 3, background: "rgba(21,20,15,.09)" }} />
                <span style={{ display: "block", width: "56%", height: 5, borderRadius: 3, background: "rgba(21,20,15,.09)" }} />
              </div>
              <div className="w-pin" style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
                <span role="status" style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13.5, lineHeight: 1.4, fontWeight: 600, color: "#1A6E48" }}>
                  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  Oferty czekają
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <Link to={PATHS.offers} className="w-b2 w-f" style={DARK_BTN}>
                    Przejdź do ofert
                    <Arrow />
                  </Link>
                  <button type="button" className="w-tx w-f" onClick={change} style={{ height: 40, padding: 0, border: 0, borderRadius: 8, background: "transparent", color: "#5F5B52", font: "inherit", fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}>
                    To nie ten adres
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
