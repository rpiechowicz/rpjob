import "./account/account.css";

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { isReady, load, signOut, useAccount } from "@/account";
import { ApiError } from "@/server";
import { dayLong, dayNo, fmt, plural, whenText } from "@/ui/format";
import { PATHS, Page } from "@/ui/Shell";
import { Title } from "@/ui/Title";

import { type AccountPage, deleteAccount, deleteCv, endOthers, type Invite, loadPage, type Made, makeInvite, revokeInvite, type Source } from "./account/data";

const INVITE_STATE: Record<Invite["state"], string> = { open: "czeka", used: "wykorzystane", revoked: "cofnięte", expired: "wygasło" };
const SOURCE_STATE: Record<Source["status"], string> = { ok: "aktualne", failed: "ostatnie pobranie nieudane", running: "pobieranie trwa", never: "jeszcze nie pobrane" };

function say(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return "Nie ma połączenia z serwerem. Spróbuj za chwilę.";
    if (e.status === 429) return "Za dużo naraz. Spróbuj później.";
    if (e.detail) return e.detail;
  }
  return "Coś poszło nie tak. Spróbuj jeszcze raz.";
}

/** A thing that cannot be taken back asks twice: the button turns into the question */
function Sure({ label, ask, yes, busy, onYes }: { label: string; ask: string; yes: string; busy: boolean; onYes: () => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <div className="k-row">
        <button type="button" className="o-act k-btn danger w-f" onClick={() => setOpen(true)}>
          {label}
        </button>
      </div>
    );
  }
  return (
    <>
      <p className="k-p" style={{ marginTop: 12, color: "#EFECE5" }}>{ask}</p>
      <div className="k-row" style={{ marginTop: 10 }}>
        <button type="button" className="o-act k-btn danger w-f" disabled={busy} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="o-act k-btn q w-f" disabled={busy} onClick={() => setOpen(false)}>
          Zostaw
        </button>
      </div>
    </>
  );
}

/**
 * The account: who is signed in, the ways out (sign out, the other browsers, the CV, the account itself), the invitations
 * this person made, and where the offers come from with how fresh each source is.
 */
export default function Account() {
  const account = useAccount();
  const navigate = useNavigate();
  const [page, setPage] = useState<AccountPage | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [email, setEmail] = useState("");
  const [made, setMade] = useState<Made | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [said, setSaid] = useState("");
  const alive = useRef(true);

  const refresh = () =>
    loadPage().then(
      (p) => alive.current && setPage(p),
      (e) => alive.current && setError(say(e)),
    );

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, []);

  /** One thing at a time: `what` names the button that is working */
  const run = async (what: string, job: () => Promise<unknown>, after?: () => void) => {
    if (busy) return;
    setBusy(what);
    setError("");
    setSaid("");
    try {
      await job();
      after?.();
    } catch (e) {
      if (alive.current) setError(say(e));
    } finally {
      if (alive.current) setBusy("");
    }
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy("invite");
    setInviteError("");
    setCopied(false);
    try {
      const got = await makeInvite(email.trim(), note.trim());
      if (!alive.current) return;
      setMade(got);
      setNote("");
      setEmail("");
      await refresh();
    } catch (err) {
      if (alive.current) setInviteError(say(err));
    } finally {
      if (alive.current) setBusy("");
    }
  };

  const copy = async () => {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.url);
      setCopied(true);
    } catch {
      // No clipboard (an old browser, no permission): the link stays on screen to be marked by hand
    }
  };

  const ready = !!account && isReady(account);
  const hasCv = !!account?.cv;
  const others = page ? page.sessions - 1 : 0;
  const invites = page?.invites ?? [];
  const sources = page?.sources ?? [];
  const adverts = sources.reduce((n, s) => n + s.adverts, 0);

  return (
    <Page mode={ready ? "app" : "start"} fit>
      <main>
        <div className="w-wrap">
          <section className="a-hero o-top" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 56, textAlign: "center" }}>
            <Title lead="Twoje" pill="konto" />
            <p className="w-fade a-lede" style={{ margin: "20px 0 0", maxWidth: 520, fontSize: 17, lineHeight: 1.55, color: "#B5B0A6", animationDelay: "160ms" }}>
              <span style={{ display: "block", textWrap: "balance" }}>Twoje dane, zaproszenia dla znajomych</span>
              <span style={{ display: "block", textWrap: "balance" }}>i to, skąd bierzemy oferty.</span>
            </p>
          </section>

          <div className="a-work w-fade" style={{ marginTop: 44, animationDelay: "220ms" }}>
            <section className="a-sheet k-sheet" aria-label="Konto">
              {/* The bar on top of the sheet, as every sheet of the app has one: who is signed in, and the way out */}
              <div className="k-bar">
                <div className="k-who">
                  <p className="k-lab w-mono">Zalogowano jako</p>
                  <p className="k-mail">{account?.email}</p>
                </div>
                <button type="button" className="o-act k-btn w-f" onClick={() => { signOut(); void navigate(PATHS.gate); }}>
                  Wyloguj się
                </button>
              </div>
              <div className="k-body">
              {page ? (
                <p className="k-facts">
                  <span>Konto od {dayLong(dayNo(page.since))} {new Date(page.since).getFullYear()}</span>
                  <span>
                    {page.sessions} {plural(page.sessions, ["zalogowana przeglądarka", "zalogowane przeglądarki", "zalogowanych przeglądarek"])}
                  </span>
                </p>
              ) : null}
              {others > 0 ? (
                <div className="k-row">
                  <button
                    type="button"
                    className="o-act k-btn w-f"
                    disabled={!!busy}
                    onClick={() => run("others", endOthers, () => { setSaid("Wylogowano z pozostałych przeglądarek."); void refresh(); })}
                  >
                    Wyloguj pozostałe ({others})
                  </button>
                </div>
              ) : null}
              {said ? <p className="k-ok" role="status">{said}</p> : null}
              {error ? <p className="k-err" role="alert">{error}</p> : null}

              {hasCv ? (
                <div className="k-sec">
                  <h2 className="k-h">Usuń CV</h2>
                  <p className="k-p">Usuwamy plik i wszystko, co z niego odczytaliśmy. Zapisane wymagania i Twoje aplikacje zostają, a aplikacja poprosi o CV od nowa.</p>
                  <Sure
                    label="Usuń CV"
                    ask="Usunąć CV? Tego nie da się cofnąć."
                    yes="Tak, usuń CV"
                    busy={busy === "cv"}
                    onYes={() => run("cv", async () => { await deleteCv(); await load(); }, () => void navigate(PATHS.welcome))}
                  />
                </div>
              ) : null}

              <div className="k-sec">
                <h2 className="k-h">Usuń konto</h2>
                <p className="k-p">Znika wszystko, co Twoje: CV, wymagania, oznaczenia ofert i aplikacje. Żeby wrócić, potrzebne będzie nowe zaproszenie.</p>
                <Sure
                  label="Usuń konto"
                  ask="Usunąć konto na dobre? Tego nie da się cofnąć."
                  yes="Tak, usuń konto"
                  busy={busy === "account"}
                  onYes={() => run("account", deleteAccount, () => { signOut(); void navigate(PATHS.gate); })}
                />
              </div>
              </div>
            </section>

            <div className="k-side">
              <section aria-labelledby="k-inv">
                <div className="k-head">
                  <h2 id="k-inv">Zaproszenia</h2>
                  {page ? <span>{page.invitesLeft > 0 ? `możesz wystawić jeszcze ${page.invitesLeft}` : "limit czekających zaproszeń wykorzystany"}</span> : null}
                </div>
                <p className="k-p" style={{ marginTop: 12 }}>Do rpjob wchodzi się tylko z zaproszeniem. Link działa raz i przez 7 dni; adres e-mail zawęża go do jednej osoby.</p>
                <form className="k-form" onSubmit={invite}>
                  <input className="k-in w-f" aria-label="Dla kogo (notatka)" placeholder="Dla kogo, np. Kuba z pracy" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
                  <input className="k-in w-f" aria-label="Adres e-mail (opcjonalnie)" placeholder="E-mail (opcjonalnie)" type="email" maxLength={320} value={email} onChange={(e) => setEmail(e.target.value)} />
                  <button type="submit" className="o-act k-btn main w-f" disabled={!!busy || (page ? page.invitesLeft <= 0 : true)}>
                    Wystaw zaproszenie
                  </button>
                </form>
                {inviteError ? <p className="k-err" role="alert">{inviteError}</p> : null}
                {made ? (
                  <>
                    <div className="k-link">
                      <code className="w-mono">{made.url}</code>
                      <button type="button" className="o-act k-btn w-f" onClick={copy}>
                        {copied ? "Skopiowano" : "Kopiuj link"}
                      </button>
                    </div>
                    <p className="k-s" style={{ marginTop: 6 }}>Skopiuj go teraz: pokazujemy link tylko raz.</p>
                  </>
                ) : null}
                {invites.length ? (
                  <ul className="k-list">
                    {invites.map((i) => (
                      <li key={i.id} className="k-item">
                        <div>
                          <span className="k-t">{i.note || i.email || "Zaproszenie bez opisu"}</span>
                          <span className="k-s">
                            {i.state === "used"
                              ? `${i.usedBy || "ktoś"} · ${dayLong(dayNo(i.usedAt))}`
                              : i.state === "open"
                                ? `${i.email ? `${i.email} · ` : ""}ważne do ${dayLong(dayNo(i.until))}`
                                : `wystawione ${dayLong(dayNo(i.madeAt))}`}
                          </span>
                        </div>
                        <span className={`k-pill ${i.state}`}>{INVITE_STATE[i.state]}</span>
                        {i.state === "open" ? (
                          <button
                            type="button"
                            className="k-x w-f"
                            disabled={!!busy}
                            onClick={() => run(`revoke${i.id}`, () => revokeInvite(i.id), () => { if (made?.id === i.id) setMade(null); void refresh(); })}
                          >
                            Cofnij
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : page ? (
                  <p className="k-none">Nie masz jeszcze żadnych zaproszeń.</p>
                ) : null}
              </section>

              <section aria-labelledby="k-src">
                <div className="k-head">
                  <h2 id="k-src">Źródła ofert</h2>
                  {page ? <span>następne pobranie {whenText(page.nextFetchAt)}</span> : null}
                </div>
                <p className="k-p" style={{ marginTop: 12 }}>
                  Oferty pobieramy dwa razy dziennie. To samo ogłoszenie z kilku portali jest u nas jedną ofertą{adverts ? `; teraz mamy ${fmt(adverts)} ${plural(adverts, ["aktywne ogłoszenie", "aktywne ogłoszenia", "aktywnych ogłoszeń"])}` : ""}.
                </p>
                <ul className="k-list">
                  {sources.map((s) => (
                    <li key={s.key} className="k-item">
                      <div>
                        <a className="k-t w-f" href={s.url} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>{s.name}</a>
                        <span className="k-s">
                          {s.goodAt ? `pobrane ${whenText(s.goodAt)} · ${fmt(s.created)} ${plural(s.created, ["nowa", "nowe", "nowych"])}, ${fmt(s.gone)} ${plural(s.gone, ["zniknęła", "zniknęły", "zniknęło"])}` : "czeka na pierwsze pobranie"}
                        </span>
                      </div>
                      <span className={`k-pill ${s.status}`}>{SOURCE_STATE[s.status]}</span>
                      <span className="k-num">
                        {fmt(s.adverts)}
                        <small>{plural(s.adverts, ["ogłoszenie", "ogłoszenia", "ogłoszeń"])}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        </div>
      </main>
    </Page>
  );
}
