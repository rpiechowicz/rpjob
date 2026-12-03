import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * The tabs over a list (offers, applications): one underline glides from the tab you were on to the one you pick (the owner:
 * "zmień animację przełączania"), each tab with its count. Styles: `.o-tabs` in ui/base.css.
 */
export function Tabs<T extends string>({ items, tab, onTab, label }: { items: [id: T, name: string, count: number][]; tab: T; onTab: (t: T) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<{ x: number; w: number; on: boolean }>({ x: 0, w: 0, on: false });
  const at = items.findIndex(([id]) => id === tab);
  const measure = () => {
    const el = box.current?.querySelectorAll("button")[at];
    if (!el) return;
    setLine((l) => (l.x === el.offsetLeft && l.w === el.offsetWidth ? l : { x: el.offsetLeft, w: el.offsetWidth, on: l.w > 0 }));
  };
  // After every render: a count that changes its width moves the line too
  useLayoutEffect(measure);
  useEffect(() => {
    void document.fonts?.ready.then(measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="o-tabs" role="group" aria-label={label} ref={box}>
      {items.map(([id, name, n]) => (
        <button key={id} type="button" className={`w-f t-${id}`} aria-pressed={tab === id} onClick={() => onTab(id)}>
          <span>{name}</span>
          <span className="k w-mono">{n}</span>
        </button>
      ))}
      <span className={`ind${line.on ? " live" : ""}`} aria-hidden="true" style={{ transform: `translateX(${line.x}px)`, width: line.w }} />
    </div>
  );
}
