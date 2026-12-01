import { type Offer, score } from "./data";

type Props = {
  /** The dialog is up (the page's class has-ask shows it; this only hides it from assistive technology meanwhile) */
  open: boolean;
  /** The offer asked about; kept while the dialog fades away */
  offer: Offer | null;
  onYes: () => void;
  onNo: () => void;
  yesRef: React.Ref<HTMLButtonElement>;
};

/** Back from the advert: "CV wysłane?". A sheet over the dimmed page; Escape and the backdrop mean "Jeszcze nie" */
export function AskDialog({ open, offer, onYes, onNo, yesRef }: Props) {
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      onNo();
      return;
    }
    // The page behind is dimmed, so Tab stays between the two answers
    if (e.key === "Tab") {
      const stops = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(".o-mb"));
      const at = stops.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length]?.focus();
    }
  };
  return (
    <div className="o-modal" role="dialog" aria-modal="true" aria-labelledby="o-ask-h" aria-hidden={!open} onKeyDown={onKey}>
      <button type="button" className="o-modal-bg" tabIndex={-1} aria-label="Zamknij. Odpowiedź: jeszcze nie" onClick={onNo} />
      <div className="o-ask">
        <span className="a-fold" aria-hidden="true" />
        <span className="w-mono" style={{ display: "block", fontSize: 11.5, lineHeight: "12px", letterSpacing: "0.06em", color: "#8C877D" }}>
          PO POWROCIE Z OGŁOSZENIA
        </span>
        <span style={{ display: "block", height: 1, marginTop: 14, background: "#3A3731" }} />
        <div style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", alignItems: "start", columnGap: 14, marginTop: 20 }}>
          <span className="o-tag" aria-hidden="true">
            {offer ? score(offer.s) : ""}
          </span>
          <span style={{ display: "block", minWidth: 0 }}>
            <span style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden", fontSize: 15, lineHeight: 1.35, fontWeight: 600, color: "#EFECE5" }}>{offer ? offer.t : ""}</span>
            <span style={{ display: "block", marginTop: 2, fontSize: 13, lineHeight: 1.45, color: "#8C877D" }}>{offer ? offer.c : ""}</span>
          </span>
        </div>
        <h2 id="o-ask-h" style={{ margin: "24px 0 0", fontSize: 26, lineHeight: 1.15, fontWeight: 700, letterSpacing: "-0.03em", color: "#FFFFFF" }}>
          CV wysłane?
        </h2>
        <p style={{ margin: "8px 0 0", fontSize: 14.5, lineHeight: 1.55, color: "#B5B0A6", textWrap: "pretty" }}>Jeśli tak, ta oferta dostanie kartkę w Aplikacjach: etap, historię i notatkę. Jeśli nie, zapytamy po następnym „Aplikuj”.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 22 }}>
          <button type="button" className="o-mb p o-yes w-f" ref={yesRef} onClick={onYes}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6 9 17l-5-5" />
            </svg>
            Tak, wysłane
          </button>
          <button type="button" className="o-mb o-no w-f" onClick={onNo}>
            Jeszcze nie
          </button>
        </div>
      </div>
    </div>
  );
}
