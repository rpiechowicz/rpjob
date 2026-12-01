/** Small pieces the eight editors and the foot share: icons, an editor's head, a ticked option. */

export function Cross({ size = 13, width = 2.4 }: { size?: number; width?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round">
      <path d="M6 6l12 12" />
      <path d="M18 6 6 18" />
    </svg>
  );
}

export function Plus({ size = 12, width = 2.4 }: { size?: number; width?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round">
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

export function Minus() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M5 12h14" />
    </svg>
  );
}

export function BackArrow() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </svg>
  );
}

const LINK: React.CSSProperties = { minHeight: 44, padding: "0 4px", border: 0, borderRadius: 8, background: "transparent", color: "#B5B0A6", font: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer" };

/** An editor's head: the point's number and name, and on the right the word that clears the point (when there is something to clear) */
export function PaneHead({ at, name, clear, onClear }: { at: number; name: string; clear?: string; onClear?: () => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: onClear ? "space-between" : undefined, gap: onClear ? 16 : undefined, minHeight: 44 }}>
      <h2 id={`q-h${at}`} style={{ margin: 0, fontSize: 17, lineHeight: 1.3, fontWeight: 600, letterSpacing: "-0.01em", color: "#EFECE5" }}>
        <span className="q-no w-mono" aria-hidden="true">{`0${at + 1}`}</span>
        {name}
      </h2>
      {clear ? (
        <button type="button" className="a-lnk w-f" onClick={onClear} style={LINK}>
          {clear}
        </button>
      ) : null}
    </div>
  );
}

export function Desc({ children }: { children: React.ReactNode }) {
  return <p style={{ margin: 0, maxWidth: 540, paddingBottom: 16, fontSize: 14, lineHeight: 1.5, color: "#B5B0A6", textWrap: "pretty" }}>{children}</p>;
}

/** The small grey name above a group of chips */
export const HINT: React.CSSProperties = { fontSize: 13, color: "#8C877D" };
export const GROUP: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 10 };
export const CHIPS: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8 };

type OptProps = { name: string; sub?: string; on: boolean; onClick: () => void; className?: string; style?: React.CSSProperties };

/** One line you tick: a box, a name, and sometimes a word of explanation under it */
export function Opt({ name, sub, on, onClick, className, style }: OptProps) {
  return (
    <button type="button" className={`q-opt w-f${className ? ` ${className}` : ""}${on ? " on" : ""}`} aria-pressed={on} onClick={onClick} style={style}>
      <span className="a-tg" aria-hidden="true">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
      {sub === undefined ? (
        <span className="nm">{name}</span>
      ) : (
        <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0, padding: "4px 0" }}>
          <span className="nm">{name}</span>
          <span style={{ fontSize: 13.5, color: "#8C877D" }}>{sub}</span>
        </span>
      )}
    </button>
  );
}
