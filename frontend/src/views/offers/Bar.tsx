import { portalOf } from "@/ui/format";

type Props = {
  /** Where the open offer is: "Nowe · 1 z 4" */
  pos: string;
  noPrev: boolean;
  noNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  /** The open offer was rejected: the first action brings it back */
  restore: boolean;
  saved: boolean;
  /** The CV already went there: the last action only opens the advert */
  sent: boolean;
  href: string;
  onReject: () => void;
  onSave: () => void;
  onApply: () => void;
};

const stroke = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

/**
 * On a desktop the actions sit on top of the offer they are about, not in a bar under the whole page (variant F): the way to
 * its neighbours, then Odrzuć, Zapisz and the paper button to the advert, each with its key.
 */
export function Bar(p: Props) {
  return (
    <div className="of-bar">
      <button type="button" className="o-sq w-f" aria-label="Poprzednia oferta" disabled={p.noPrev} onClick={p.onPrev}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" strokeWidth="2" {...stroke}>
          <path d="m15 6-6 6 6 6" />
        </svg>
      </button>
      <button type="button" className="o-sq w-f" aria-label="Następna oferta" disabled={p.noNext} onClick={p.onNext}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" strokeWidth="2" {...stroke}>
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
      <span className="pos w-mono" aria-live="polite">
        {p.pos}
      </span>
      <span className="sp" />
      <button type="button" className="o-act q w-f" aria-label={p.restore ? "Przywróć tę ofertę" : "Odrzuć tę ofertę"} aria-keyshortcuts="X" onClick={p.onReject}>
        {p.restore ? (
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" strokeWidth="2.2" {...stroke}>
            <path d="M9 14 4 9l5-5" />
            <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
          </svg>
        ) : (
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" strokeWidth="2.2" {...stroke}>
            <path d="M6 6l12 12" />
            <path d="M18 6 6 18" />
          </svg>
        )}
        <span key={+p.restore} className="go-tx">{p.restore ? "Przywróć" : "Odrzuć"}</span>
        <kbd>X</kbd>
      </button>
      <button type="button" className="o-act w-f" aria-pressed={p.saved} aria-label={p.saved ? "Zapisana. Usuń z zapisanych" : "Zapisz tę ofertę"} aria-keyshortcuts="S" onClick={p.onSave}>
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path className="o-bm" d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z" />
        </svg>
        <span key={+p.saved} className="go-tx">{p.saved ? "Zapisana" : "Zapisz"}</span>
        <kbd>S</kbd>
      </button>
      <a href={p.href} target="_blank" rel="noopener" className="w-b1 w-f o-go" title={`Otworzy ogłoszenie w ${portalOf(p.href)}`} onClick={p.onApply}>
        {/* Keyed by its words: when they change (another portal, or the CV was sent) the new ones come in softly */}
        <span key={`${p.sent}${portalOf(p.href)}`} className="go-tx">{`${p.sent ? "Ogłoszenie" : "Aplikuj"} w ${portalOf(p.href)}`}</span>
        <svg className="w-arr" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" strokeWidth="2.2" {...stroke}>
          <path d="M7 17 17 7" />
          <path d="M8 7h9v9" />
        </svg>
      </a>
    </div>
  );
}
