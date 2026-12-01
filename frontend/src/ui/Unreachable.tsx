import { Page } from "@/ui/Shell";

/** The server could not be asked: the app has nothing to show but this, and a way to ask again */
export function Unreachable({ onRetry }: { onRetry: () => void }) {
  return (
    <Page mode="gate">
      <main>
        <div className="w-wrap" style={{ display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 120, paddingBottom: 120, textAlign: "center" }}>
          <h1 className="w-fade" style={{ margin: 0, fontSize: 28, lineHeight: 1.2, fontWeight: 700, letterSpacing: "-0.02em", color: "#EFECE5" }}>
            Nie możemy połączyć się z rpjob
          </h1>
          <p className="w-fade" style={{ margin: "16px 0 0", maxWidth: 440, fontSize: 16, lineHeight: 1.55, color: "#B5B0A6", textWrap: "balance", animationDelay: "120ms" }}>
            Twoje oferty i CV są bezpieczne. Sprawdź połączenie i spróbuj jeszcze raz.
          </p>
          <button
            type="button"
            className="w-b1 w-f w-fade"
            onClick={onRetry}
            style={{ marginTop: 28, height: 46, padding: "0 18px", border: 0, borderRadius: 10, background: "#F1EEE6", color: "#15140F", font: "inherit", fontSize: 15, fontWeight: 600, cursor: "pointer", animationDelay: "220ms" }}
          >
            Spróbuj jeszcze raz
          </button>
        </div>
      </main>
    </Page>
  );
}
