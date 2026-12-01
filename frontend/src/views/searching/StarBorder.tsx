import { useEffect, useRef } from "react";

import { clamp, STAR_HEAD, STAR_MS, STAR_TAIL, T_DONE, T_RATED } from "./data";
import type { Run } from "./run";

type Rgb = readonly [number, number, number];

function mix(a: Rgb, b: Rgb, u: number): Rgb {
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}
function rgba(c: Rgb, a: number): string {
  return `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${Math.max(0, Math.min(1, a))})`;
}

/** Star Border round the button, as the component draws it: a trail that fades towards its tail, a soft glow along it,
    a bloom at the head; a quicker lap as the result comes, and a flash of the whole edge when it is in */
function paint(cv: HTMLCanvasElement, t: number) {
  const box = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(box.width);
  const H = Math.round(box.height);
  if (!W || !H) return;
  const pw = Math.round(W * dpr);
  const ph = Math.round(H * dpr);
  if (cv.width !== pw || cv.height !== ph) {
    cv.width = pw;
    cv.height = ph;
  }
  const g = cv.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const reveal = clamp((t - 250) / 600) * (1 - clamp((t - (T_DONE + 250)) / 450));
  const flash = t >= T_DONE ? Math.max(0, 1 - (t - T_DONE) / 650) : 0;
  if (reveal <= 0 && flash <= 0) return;
  // The canvas is 20px larger than the button on every side, so the glow is not cut
  const B = 20;
  const w = W - 2 * B - 1;
  const h = H - 2 * B - 1;
  const r = 9.5;
  const sx = w - 2 * r;
  const sy = h - 2 * r;
  const arc = (Math.PI * r) / 2;
  const total = 2 * sx + 2 * sy + 4 * arc;
  /** The point at a distance along the button's edge, clockwise from the top left */
  const at = (dist: number): [number, number] => {
    let d = ((dist % total) + total) % total;
    if (d < sx) return [r + d, 0];
    d -= sx;
    if (d < arc) return [w - r + Math.sin(d / r) * r, r - Math.cos(d / r) * r];
    d -= arc;
    if (d < sy) return [w, r + d];
    d -= sy;
    if (d < arc) return [w - r + Math.cos(d / r) * r, h - r + Math.sin(d / r) * r];
    d -= arc;
    if (d < sx) return [w - r - d, h];
    d -= sx;
    if (d < arc) return [r - Math.sin(d / r) * r, h - r + Math.cos(d / r) * r];
    d -= arc;
    if (d < sy) return [0, h - r - d];
    d -= sy;
    return [r - Math.cos(d / r) * r, r - Math.sin(d / r) * r];
  };
  g.translate(B + 0.5, B + 0.5);
  g.globalCompositeOperation = "lighter";
  const GLOW = 0.6;
  const laps = t / STAR_MS + (t > T_RATED ? ((t - T_RATED) / STAR_MS) * 2.4 : 0);
  const head = laps * total;
  const len = total * 0.34;
  const PASSES = 16;
  if (reveal > 0) {
    // The trail is laid down as whole strokes of growing length, all starting at the head: where more of them overlap it is
    // brighter, so it fades towards the tail without a single seam
    g.lineCap = "round";
    g.lineJoin = "round";
    for (let k = 0; k < PASSES; k++) {
      const reachBack = len * (1 - Math.pow(k / PASSES, 1 / 1.7));
      const u = k / (PASSES - 1);
      const tone = mix(mix(STAR_TAIL, STAR_HEAD, u), [255, 255, 255], Math.pow(u, 5) * 0.7);
      g.beginPath();
      const first = at(head);
      g.moveTo(first[0], first[1]);
      for (let d = 2; d < reachBack; d += 2) {
        const q = at(head - d);
        g.lineTo(q[0], q[1]);
      }
      const end = at(head - reachBack);
      g.lineTo(end[0], end[1]);
      g.lineWidth = 2 + 6 * GLOW;
      g.strokeStyle = rgba(tone, ((0.16 * GLOW * reveal) / PASSES) * 4);
      g.stroke();
      g.lineWidth = 1.5;
      g.strokeStyle = rgba(tone, (reveal / PASSES) * 1.5);
      g.stroke();
    }
    const hp = at(head);
    const reach = 12 + 40 * GLOW;
    const bloom = g.createRadialGradient(hp[0], hp[1], 0, hp[0], hp[1], reach);
    const power = 0.4 * GLOW * reveal;
    bloom.addColorStop(0, rgba(STAR_HEAD, power));
    bloom.addColorStop(0.2, rgba(STAR_HEAD, power * 0.4));
    bloom.addColorStop(0.5, rgba(STAR_HEAD, power * 0.1));
    bloom.addColorStop(1, rgba(STAR_HEAD, 0));
    g.fillStyle = bloom;
    g.fillRect(hp[0] - reach, hp[1] - reach, reach * 2, reach * 2);
  }
  if (flash > 0) {
    g.lineWidth = 1 + 2 * GLOW;
    g.strokeStyle = rgba(STAR_HEAD, flash * 0.5);
    g.beginPath();
    if (g.roundRect) g.roundRect(0, 0, w, h, r);
    else g.rect(0, 0, w, h);
    g.stroke();
  }
}

/** The light going round the search button while the search runs, drawn from the same clock as the field */
export function StarBorder({ run }: { run: Run }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    paint(cv, run.now());
    const off = run.subscribe((t) => paint(cv, t));
    const ro = new ResizeObserver(() => paint(cv, run.now()));
    ro.observe(cv);
    return () => {
      off();
      ro.disconnect();
    };
  }, [run]);
  return <canvas className="s-star" ref={ref} aria-hidden="true" />;
}
