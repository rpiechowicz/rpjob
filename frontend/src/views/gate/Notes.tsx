import { Link } from "react-router";

import { PATHS } from "@/ui/Shell";

type NoteProps = {
  id: string;
  side: "l" | "r";
  title: string;
  lines: string[];
  children: React.ReactNode;
};

/** A margin note beside the sheet: a heading, three lines, one quiet remark */
function Note({ id, side, title, lines, children }: NoteProps) {
  return (
    <aside className={`w-note w-n${side}`} aria-labelledby={id}>
      <span className="w-lead" aria-hidden="true" />
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h2 id={id} style={{ margin: 0, fontSize: 15, lineHeight: "20px", fontWeight: 600, color: "#EFECE5" }}>
          {title}
        </h2>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4, fontSize: 14.5, lineHeight: 1.5, color: "#B5B0A6" }}>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p style={{ margin: "2px 0 0", fontSize: 13, lineHeight: 1.5, color: "#8C877D" }}>{children}</p>
      </div>
    </aside>
  );
}

/** The two notes: how signing in works, or (with a living invitation) what is inside and how the account is made */
export function Notes({ invite }: { invite: boolean }) {
  if (invite) {
    return (
      <>
        <Note id="g-n3" side="l" title="Co jest w środku" lines={["Oferty IT dopasowane do Twojego CV", "Ocena 0–10 przy każdej ofercie", "Nowe ogłoszenia dwa razy dziennie"]}>
          Liczymy to regułami, bez AI.
        </Note>
        <Note id="g-n4" side="r" title="Jak powstaje konto" lines={["Podajesz adres e-mail", "Przepisujesz kod z maila", "Hasła nie ma"]}>
          Masz już konto?{" "}
          <Link to={PATHS.gate} className="w-f" style={{ borderRadius: 4, fontWeight: 600 }}>
            Zaloguj się
          </Link>
        </Note>
      </>
    );
  }
  return (
    <>
      <Note id="g-n1" side="l" title="Bez hasła" lines={["Podajesz adres e-mail", "Przepisujesz kod z maila", "Kod działa 10 minut"]}>
        Na tym urządzeniu logujesz się raz.
      </Note>
      <Note id="g-n2" side="r" title="Tylko na zaproszenie" lines={["Konto powstaje z linku od znajomego", "Link działa raz, przez 7 dni", "Twoje CV widzisz tylko Ty"]}>
        Nie masz konta? Poproś o zaproszenie kogoś, kto już je ma.
      </Note>
    </>
  );
}
