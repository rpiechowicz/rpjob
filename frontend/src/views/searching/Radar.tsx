import { useEffect, useRef } from "react";

import { A0, clamp, DOT_A, DOT_OUT, DOT_R, ease, IN_MS, LEFT, N, OMEGA, SCORE_MS, SCORES, STAY_AT, T_FILTER, T_IN, T_LAST, T_SCORE, ZOOM, ZOOM_MS } from "./data";
import type { Run } from "./run";

const TAU = Math.PI * 2;

/** The field at one moment of the run: the dial, the sweep, every advert as a dot, the ones that stay scored and sized */
function paint(cv: HTMLCanvasElement, t: number) {
  const box = cv.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(box.width);
  const h = Math.round(box.height);
  if (!w || !h) return;
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (cv.width !== pw || cv.height !== ph) {
    cv.width = pw;
    cv.height = ph;
  }
  const g = cv.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(w, h) / 2 - 2;
  const F = R * 0.93;
  const zoomT = ease(clamp((t - (T_SCORE - 220)) / ZOOM_MS));
  // One approach, as the scoring starts: the field comes closer inside the dial, which stays where it is, and the offers
  // that were found spread out and grow with it (the owner, 2026-12-03: "koło zostaw, tylko przybliż w środku", then "na
  // jedno przybliżenie… coś pomiędzy")
  const zoom = 1 + (ZOOM - 1) * zoomT;
  const small = R < 200;

  // The dial: range rings and fine marks on the rim
  g.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    g.beginPath();
    g.arc(cx, cy, (F * i) / 3.2, 0, TAU);
    g.strokeStyle = "#1E1D1A";
    g.stroke();
  }
  g.beginPath();
  g.arc(cx, cy, R, 0, TAU);
  g.strokeStyle = "#2B2924";
  g.stroke();
  g.strokeStyle = "#2B2924";
  g.beginPath();
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const r1 = R - (i % 6 === 0 ? 7 : 3.5);
    g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
  }
  g.stroke();

  g.save();
  g.beginPath();
  g.arc(cx, cy, R * 0.955, 0, TAU);
  g.clip();

  // The sweep: a trail and a bright edge. It comes on while the adverts rest, and fades once the last line is done
  const sweepOn = clamp((t - (T_FILTER - 320)) / 320) * (1 - clamp((t - T_LAST) / 420));
  if (sweepOn > 0) {
    const a = A0 + OMEGA * (t - T_FILTER);
    if (g.createConicGradient) {
      const cg = g.createConicGradient(a, cx, cy);
      cg.addColorStop(0, "rgba(68,96,240,0)");
      cg.addColorStop(0.7, "rgba(68,96,240,0)");
      cg.addColorStop(0.9, `rgba(68,96,240,${0.07 * sweepOn})`);
      cg.addColorStop(1, `rgba(111,134,255,${0.3 * sweepOn})`);
      g.fillStyle = cg;
      g.beginPath();
      g.arc(cx, cy, R, 0, TAU);
      g.fill();
    }
    const lg = g.createLinearGradient(cx, cy, cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    lg.addColorStop(0, `rgba(147,165,255,${0.15 * sweepOn})`);
    lg.addColorStop(1, `rgba(147,165,255,${0.95 * sweepOn})`);
    g.strokeStyle = lg;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    g.stroke();
  }

  // Rings going out from the middle while it searches
  if (t > T_IN && t < T_LAST + 1900) {
    for (let j = 0; j < 3; j++) {
      const born = Math.floor((t - T_IN) / 900 - j) * 900 + T_IN;
      const p = (t - born) / 1800;
      if (born < T_IN || born > T_LAST - 200 || p < 0 || p > 1) continue;
      g.beginPath();
      g.arc(cx, cy, Math.max(1, R * (1 - Math.pow(1 - p, 2.2))), 0, TAU);
      g.strokeStyle = `rgba(111,134,255,${0.34 * (1 - p)})`;
      g.lineWidth = 1.5;
      g.stroke();
    }
  }

  // The adverts. Steady ones are drawn in one go; the ones changing right now, one by one
  const base = small ? 1.05 : 1.45;
  const GROW = IN_MS - 280;
  g.fillStyle = "#2A2824";
  g.beginPath();
  for (let i = LEFT; i < N; i++) {
    if (t < DOT_OUT[i] + 420) continue;
    const rr = DOT_R[i] * F * zoom;
    if (rr > R) continue;
    const x = cx + Math.cos(DOT_A[i]) * rr;
    const y = cy + Math.sin(DOT_A[i]) * rr;
    g.moveTo(x + base * 0.8, y);
    g.arc(x, y, base * 0.8, 0, TAU);
  }
  g.fill();
  g.fillStyle = "#A39E93";
  g.beginPath();
  for (let i = LEFT; i < N; i++) {
    if (t >= DOT_OUT[i] || t < T_IN + DOT_R[i] * GROW + 280) continue;
    const rr = DOT_R[i] * F * zoom;
    if (rr > R) continue;
    const x = cx + Math.cos(DOT_A[i]) * rr;
    const y = cy + Math.sin(DOT_A[i]) * rr;
    g.moveTo(x + base, y);
    g.arc(x, y, base, 0, TAU);
  }
  g.fill();
  for (let i = LEFT; i < N; i++) {
    const out = DOT_OUT[i];
    if (t >= out + 420) continue;
    const seen = clamp((t - (T_IN + DOT_R[i] * GROW)) / 280);
    if (seen <= 0 || (seen >= 1 && t < out)) continue;
    const rr = DOT_R[i] * F * zoom;
    if (rr > R) continue;
    const x = cx + Math.cos(DOT_A[i]) * rr;
    const y = cy + Math.sin(DOT_A[i]) * rr;
    if (t < out) {
      // Coming in: it grows as it appears
      g.globalAlpha = seen;
      g.fillStyle = "#A39E93";
      g.beginPath();
      g.arc(x, y, base * (0.4 + 0.6 * seen), 0, TAU);
      g.fill();
    } else {
      // Going out: lit by the sweep for an instant, then fading to the dark of the ones long gone
      const gone = (t - out) / 420;
      const lit = 1 - clamp(gone / 0.45);
      g.globalAlpha = 1;
      g.fillStyle = "#2A2824";
      g.beginPath();
      g.arc(x, y, base * 0.8, 0, TAU);
      g.fill();
      g.globalAlpha = Math.pow(1 - gone, 1.6);
      g.fillStyle = lit > 0 ? "#93A5FF" : "#6E6A61";
      g.beginPath();
      g.arc(x, y, base * (0.8 + 0.9 * lit), 0, TAU);
      g.fill();
    }
  }
  g.globalAlpha = 1;
  // The ones that stay: scored one after another, best first, and sized by the score
  const gap = (SCORE_MS - 650) / LEFT;
  // An answer that came after the first dots were drawn: the ones that stay brighten out of the grey of the rest
  const stay = clamp((t - STAY_AT) / 320);
  const unrated = stay >= 1 ? "#EFECE5" : `rgb(${Math.round(163 + 76 * stay)},${Math.round(158 + 78 * stay)},${Math.round(147 + 82 * stay)})`;
  for (let i = LEFT - 1; i >= 0; i--) {
    const seen = clamp((t - (T_IN + DOT_R[i] * GROW)) / 280);
    if (seen <= 0) continue;
    const rr = DOT_R[i] * F * zoom;
    const x = cx + Math.cos(DOT_A[i]) * rr;
    const y = cy + Math.sin(DOT_A[i]) * rr;
    const s = SCORES[i] ?? 0;
    const rated = clamp((t - (T_SCORE + 250 + i * gap)) / 340);
    const top = s >= 8;
    const good = s >= 7;
    const big = (small ? 0.74 : 1) * (top ? 5.2 : good ? 4.1 : 3.2);
    const r = base * (0.4 + 0.6 * seen) + (big - base) * rated * zoomT + (rated > 0 && rated < 1 ? 1.7 * Math.sin(rated * Math.PI) : 0);
    g.globalAlpha = seen;
    if (top && rated > 0) {
      g.shadowColor = `rgba(111,134,255,${0.9 * rated})`;
      g.shadowBlur = 12 * rated;
    }
    g.fillStyle = rated <= 0 ? unrated : top ? "#93A5FF" : good ? "#C9D1FF" : "#B5B0A6";
    g.beginPath();
    g.arc(x, y, r * (1 + 0.2 * zoomT), 0, TAU);
    g.fill();
    g.shadowBlur = 0;
  }
  g.globalAlpha = 1;
  g.restore();

  // The middle: you
  if (zoomT < 0.5) {
    g.beginPath();
    g.arc(cx, cy, 3, 0, TAU);
    g.fillStyle = `rgba(147,165,255,${(1 - zoomT * 2) * clamp((t - T_IN + 300) / 300)})`;
    g.fill();
  }
}

/**
 * The field of the search, drawn on a canvas frame by frame from the run's clock.
 * `dip` counts the skips: each one dims the field for a moment, so the jump in time reads as a cut, not as a glitch.
 */
export function Radar({ run, dip, label }: { run: Run; dip: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    paint(cv, run.now());
    const off = run.subscribe((t) => paint(cv, t));
    // The canvas keeps the size of its box: a resize repaints it at once, also when the run is over
    const ro = new ResizeObserver(() => paint(cv, run.now()));
    ro.observe(cv);
    return () => {
      off();
      ro.disconnect();
    };
  }, [run]);
  return (
    <div className="s-stage">
      <canvas ref={ref} role="img" aria-label={label} style={{ animationName: !dip ? "none" : dip % 2 ? "sDipA" : "sDipB" }} />
      <span className="s-ping" aria-hidden="true" />
    </div>
  );
}
