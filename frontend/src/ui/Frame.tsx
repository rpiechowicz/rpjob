import { useEffect, useState, useSyncExternalStore } from "react";

import GhostFibers from "@/components/bits/GhostFibers";

import { isNarrow } from "./format";

// The app's frame, one for every view (the owner, 2026-12-03: "mechanizmy widoki mają być dzielone pomiędzy widokami,
// przełączanie pomiędzy nimi ma być smooth, ma się rozszerzać/zmniejszać - nie przeskakiwać"). Each view draws its own Page,
// so what has to stay on screen from one view to the next lives here, under all of them, mounted once:
// - the background, Ghost Fibers (React Bits), which would otherwise start over with every view;
// - the glass under the work area's two columns (the material of every container, see "Liquid glass" in base.css). A view
//   only says where its columns are (Page attaches its root); the panes glide and grow or shrink from the last view's columns
//   to the next one's, live glass all the way, while the view's content fades in over them.
// A phone and a low window scroll the page: there the containers wear the glass themselves and nothing here is drawn.

type Box = { x: number; y: number; w: number; h: number; r: number };
type Snap = { app: boolean; panes: [Box | null, Box | null]; gen: [number, number]; now: boolean };

/** Where the work area fits the window (the same query as the fit layout in base.css) */
const FIT = "(min-width:941px) and (min-height:680px)";

let snap: Snap = { app: false, panes: [null, null], gen: [0, 0], now: false };
const subs = new Set<() => void>();
const set = (next: Snap) => {
  snap = next;
  subs.forEach((f) => f());
};

let page: HTMLElement | null = null;
let raf = 0;
let resizing = 0;
const sizes = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => soon()) : null;
const kids = typeof MutationObserver !== "undefined" ? new MutationObserver(() => watch()) : null;

/** Where a column is laid out, without the transforms of an entrance under way (the panes come in on their own) */
function boxOf(el: HTMLElement): Box {
  let x = 0;
  let y = 0;
  for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft;
    y += n.offsetTop;
  }
  return { x: x - window.scrollX, y: y - window.scrollY, w: el.offsetWidth, h: el.offsetHeight, r: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 };
}

const same = (a: Box | null, b: Box | null) =>
  a === b || (!!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5 && a.r === b.r);

function columns(): HTMLElement[] {
  if (!page) return [];
  return [...page.querySelectorAll<HTMLElement>(":scope > main > .w-wrap > .a-work > *")];
}

/** Observes the view's columns again (a view can swap one for another: a list for its empty state) */
function watch(): void {
  sizes?.disconnect();
  for (const c of columns()) sizes?.observe(c);
  soon();
}

function soon(): void {
  if (!raf) raf = requestAnimationFrame(measure);
}

function measure(): void {
  raf = 0;
  // Every view that fits the window has its columns on glass: the app's places and the first steps alike
  const on = !!page && page.classList.contains("fit") && window.matchMedia(FIT).matches;
  const found = on
    ? columns()
        .filter((c) => c.offsetWidth > 0 && c.offsetHeight > 0)
        .map(boxOf)
        .sort((a, b) => a.x - b.x)
    : [];
  const panes: [Box | null, Box | null] = [found[0] ?? null, found[1] ?? null];
  document.documentElement.classList.toggle("plated", found.length > 0);
  const now = resizing > 0;
  // The background is there under every view (the gate and the first steps too), so it never starts over
  const lit = !!page;
  if (snap.app === lit && snap.now === now && same(snap.panes[0], panes[0]) && same(snap.panes[1], panes[1])) return;
  // A pane that comes where there was none is a new one: it comes in on its own instead of growing out of a corner
  const gen: [number, number] = [snap.panes[0] || !panes[0] ? snap.gen[0] : snap.gen[0] + 1, snap.panes[1] || !panes[1] ? snap.gen[1] : snap.gen[1] + 1];
  set({ app: lit, panes, gen, now });
}

if (typeof window !== "undefined") {
  // Dragging the window's edge: the panes follow it at once instead of gliding after it
  window.addEventListener("resize", () => {
    resizing += 1;
    soon();
    window.setTimeout(() => {
      resizing -= 1;
      soon();
    }, 160);
  });
  window.matchMedia(FIT).addEventListener("change", () => soon());
}

const onAnim = () => soon();

/**
 * A view's page puts its columns under the frame's glass. The old view lets go and the next one takes hold in the same commit,
 * so the panes never see a moment with no view: they go only when no view holds them a frame later (the gate, the first steps).
 */
export function attach(el: HTMLElement): () => void {
  page?.removeEventListener("animationend", onAnim, true);
  page = el;
  el.addEventListener("animationend", onAnim, true);
  kids?.disconnect();
  const work = el.querySelector(":scope > main > .w-wrap > .a-work");
  if (work) kids?.observe(work, { childList: true });
  watch();
  return () => {
    if (page !== el) return;
    el.removeEventListener("animationend", onAnim, true);
    page = null;
    kids?.disconnect();
    sizes?.disconnect();
    soon();
  };
}

function useSnap(): Snap {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => snap,
  );
}

/** The frame itself, under the routes: drawn once for the whole app */
export function Frame() {
  const s = useSnap();
  // A phone does without the background: it is not even started there
  const [wide] = useState(() => !isNarrow());
  // The fibres stay while the app is on screen; leaving it (the gate, the first steps) they fade and then stop
  const [fibers, setFibers] = useState<"off" | "in" | "on" | "out">("off");
  useEffect(() => {
    if (!wide) return;
    if (s.app) {
      setFibers((f) => (f === "off" ? "in" : f === "out" ? "on" : f));
      return;
    }
    setFibers((f) => (f === "off" ? f : "out"));
    const t = window.setTimeout(() => setFibers((f) => (f === "out" ? "off" : f)), 500);
    return () => window.clearTimeout(t);
  }, [s.app, wide]);
  return (
    <div className={`frame${s.now ? " now" : ""}`} aria-hidden="true">
      {fibers !== "off" ? (
        <div className={`app-fibers${fibers === "out" ? " out" : ""}`}>
          {/* In the colours the owner picked on reactbits.dev ("daj tutaj ten background"), drawn as ink (lightMode) so they stay
              quiet behind the work, deaf to the pointer's clicks */}
          {/* No drifting dust, no ring on a click, and a shallow blur of depth: out of focus the dots swelled into large
              discs that came up and grew (the owner, 2026-12-03: "jakieś bąble, które pokazują się i rosną, usuń to") */}
          <GhostFibers glowColor="#6366f1" secondaryColor="#06b6d4" lineColor="#6366f1" lightMode intro={fibers === "in"} particles={0} pulseOnClick={false} depthOfField={0.3} />
        </div>
      ) : null}
      {s.panes.map((b, i) => (
        <Pane key={`${i}.${s.gen[i]}`} at={i} box={b} />
      ))}
    </div>
  );
}

// The lens (variant B of design/variants/glass.html, the owner's pick: "B soczewka pasuje mi"): what is behind a pane is bent
// near its border by a map drawn from the pane's own rounded shape, so the background curves into the rim as in real glass.
// Within EDGE px of the border each pixel shows the backdrop from further inside, more the nearer the border.
// It needs backdrop-filter:url(), which only Chromium has; elsewhere the pane keeps its blur alone.
const EDGE = 30;
const BEND = 90;
// Off since the owner chose the plain mist over the lens (2026-12-03, "A · Mgła"); kept for the way back
const LENS: boolean = false;
const canLens = LENS && typeof window !== "undefined" && "chrome" in window && typeof CSS !== "undefined" && CSS.supports("backdrop-filter", "url(#x)");

function lensMap(w: number, h: number, r: number): string {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const hx = w / 2 - r;
  const hy = h / 2 - r;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2;
      const py = y + 0.5 - h / 2;
      const qx = Math.abs(px) - hx;
      const qy = Math.abs(py) - hy;
      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const ol = Math.hypot(ox, oy);
      const inside = -(ol + Math.min(Math.max(qx, qy), 0) - r);
      let nx = 0;
      let ny = 0;
      if (ol > 0) {
        nx = (ox / ol) * Math.sign(px);
        ny = (oy / ol) * Math.sign(py);
      } else if (qx > qy) nx = Math.sign(px);
      else ny = Math.sign(py);
      const t = Math.max(0, 1 - inside / EDGE);
      const m = t * t * t * 0.5;
      const i = (y * w + x) * 4;
      d[i] = 128 - nx * m * 255;
      d[i + 1] = 128 - ny * m * 255;
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

// The last place of each pane, so one that goes fades where it stood instead of jumping to a corner. The second (right) one
// is a sheet in every view, a little denser. While a pane is on its way to a new size it is plain blurred glass; the lens of
// the new shape is drawn once it has arrived
function Pane({ at, box }: { at: number; box: Box | null }) {
  const [last, setLast] = useState(box);
  if (box && box !== last && !same(box, last)) setLast(box);
  const b = box ?? last;
  const w = b ? Math.round(b.w) : 0;
  const h = b ? Math.round(b.h) : 0;
  const r = b ? b.r : 0;
  const [lens, setLens] = useState<{ w: number; h: number; url: string } | null>(null);
  const [first] = useState(() => ({ yes: true }));
  useEffect(() => {
    if (!canLens || !w || !h) return;
    const t = window.setTimeout(
      () => {
        first.yes = false;
        setLens({ w, h, url: lensMap(w, h, r) });
      },
      first.yes ? 0 : 540,
    );
    return () => window.clearTimeout(t);
  }, [w, h, r, first]);
  if (!b) return null;
  const on = !!lens && lens.w === w && lens.h === h && !!lens.url;
  const id = `lg-lens-${at}`;
  return (
    <>
      {on ? (
        <svg width="0" height="0" style={{ position: "absolute" }}>
          <filter id={id} x="0" y="0" width={w} height={h} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feImage href={lens.url} x="0" y="0" width={w} height={h} result="m" />
            <feDisplacementMap in="SourceGraphic" in2="m" scale={BEND} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      ) : null}
      <div
        className={`pane p${at}${box ? "" : " gone"}${on ? " lensed" : ""}`}
        style={{ transform: `translate(${b.x}px,${b.y}px)`, width: b.w, height: b.h, borderRadius: b.r, ...(on ? ({ "--lens": `url(#${id})` } as React.CSSProperties) : null) }}
      />
    </>
  );
}
