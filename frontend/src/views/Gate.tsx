import "./gate/gate.css";

import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router";

import { getAccount } from "@/account";
import { sinceLoad, useTurn } from "@/ui/continuity";
import { NBSP } from "@/ui/format";
import { Page, PATHS } from "@/ui/Shell";
import { Pill } from "@/ui/Title";
import { Unreachable } from "@/ui/Unreachable";

import { type Invitation, readInvitation, ROLES } from "./gate/data";
import { Notes } from "./gate/Notes";
import { Pass } from "./gate/Pass";

/** The role in the title's pill: the next one every 2.6 s, on the page's clock (Welcome shows the same one) */
function useRole(): string {
  return ROLES[useTurn(ROLES.length, 2600)];
}

function Door({ invitation }: { invitation: Invitation | null }) {
  const role = useRole();
  // The gradient of the title runs on the page's clock, like the role
  const [sheen] = useState(sinceLoad);
  // Welcome is where a new person goes next: its code is fetched now, so the way there shows no empty page
  useEffect(() => {
    void import("@/views/Welcome");
  }, []);
  const invite = !!invitation && invitation.alive;
  const broken = !!invitation && !invitation.alive;
  const lede = broken
    ? ["Ten link już nie otworzy konta.", "Jeśli masz konto, zaloguj się kodem z maila."]
    : invite
      ? ["Masz zaproszenie do rpjob: ofert IT dopasowanych do CV.", "Konto założy się samo, wystarczy adres e-mail."]
      : ["Zaloguj się, żeby wrócić do swoich ofert.", "Bez hasła: wystarczy kod z maila."];

  return (
    <Page mode="gate" className="gate">
      <main>
        <div className="w-wrap">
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
            <p className="w-fade w-lede" style={{ margin: "26px 0 0", maxWidth: 560, fontSize: 18, lineHeight: 1.55, color: "#B5B0A6", animationDelay: "320ms" }}>
              <span style={{ display: "block", textWrap: "balance" }}>{lede[0]}</span>
              <span style={{ display: "block", textWrap: "balance" }}>{lede[1]}</span>
            </p>
          </section>

          <div className="w-stage w-fade" style={{ marginTop: 44, animationDelay: "400ms" }}>
            <Pass invite={invite} broken={broken} until={invitation?.until ?? ""} token={invite ? (invitation?.token ?? "") : ""} email={invite ? (invitation?.email ?? "") : ""} />
            <Notes invite={invite} />
          </div>
        </div>
      </main>
    </Page>
  );
}

/** The door of an invite-only app: sign in with a code from the mail, or open an invitation (which makes the account the same way) */
export default function Gate({ entry }: { entry: "login" | "invite" }) {
  const { token = "" } = useParams();
  // Someone already signed in has no business at the door (and must not use up an invitation): on to the app.
  // Looked at once, as the door opens: signing in here must not take the sheet's last word away
  const [inside] = useState(() => !!getAccount());
  // What the link's invitation is, asked before anything is shown, so the door opens saying the right thing
  const [asked, setAsked] = useState<{ token: string; invitation: Invitation | null; failed: boolean } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (inside || entry !== "invite") return;
    let mine = true;
    readInvitation(token).then(
      (invitation) => mine && setAsked({ token, invitation, failed: false }),
      () => mine && setAsked({ token, invitation: null, failed: true }),
    );
    return () => {
      mine = false;
    };
  }, [inside, entry, token, tries]);

  if (inside) return <Navigate to={PATHS.offers} replace />;
  if (entry === "login") return <Door key="login" invitation={null} />;
  if (!asked || asked.token !== token) return null;
  if (asked.failed) {
    return (
      <Unreachable
        onRetry={() => {
          setAsked(null);
          setTries((n) => n + 1);
        }}
      />
    );
  }
  // A fresh pass for each way in: going from an invitation to signing in must not carry a half-typed code over
  return <Door key={`invite/${token}`} invitation={asked.invitation} />;
}
