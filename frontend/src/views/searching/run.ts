import { T_HELD_DONE, T_SKIP, T_STILL } from "./data";

type Painter = (t: number) => void;

/**
 * The clock of one search run. The words of the page, the field and the light round the button all read the same time,
 * so they cannot drift apart. It ticks on requestAnimationFrame and stops by itself when nothing changes any more.
 */
export type Run = {
  /** The moment of the run, in ms, as of the last frame */
  now(): number;
  /** Called with the time on every frame; returns the way to stop listening */
  subscribe(fn: Painter): () => void;
  start(): void;
  stop(): void;
  /** The search's answer is in and the rest of the run is planned */
  land(): void;
  /** Jumps to the last moments of the run. False when there is nothing to skip */
  skip(): boolean;
  replay(): void;
};

/**
 * `calm`: motion is unwanted, so the page does not run: it waits at the start and shows the finished search once its answer is in.
 * `speed`: how fast the run's time passes. The run is planned in its own milliseconds (data.ts); the clock decides how
 * long one of them takes, so the whole showing is quicker or slower with nothing in it drifting apart.
 */
export function createRun(calm: boolean, speed = 1): Run {
  const subs = new Set<Painter>();
  let held: number | null = calm ? 0 : null;
  let now = 0;
  let t0 = 0;
  let raf = 0;
  let over = calm;

  const emit = () => subs.forEach((fn) => fn(now));
  const frame = () => {
    raf = 0;
    now = (performance.now() - t0) * speed;
    emit();
    if (now >= T_STILL) over = true;
    if (!over) loop();
  };
  const loop = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  return {
    now: () => now,
    subscribe(fn) {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    start() {
      cancelAnimationFrame(raf);
      raf = 0;
      if (held != null) {
        emit();
        return;
      }
      t0 = performance.now();
      over = false;
      loop();
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
    land() {
      if (held == null) return;
      held = now = T_HELD_DONE;
      emit();
    },
    skip() {
      // Nothing to jump to until the run is planned
      if (held != null || !Number.isFinite(T_SKIP) || now >= T_SKIP) return false;
      t0 = performance.now() - T_SKIP / speed;
      return true;
    },
    replay() {
      t0 = performance.now();
      held = null;
      over = false;
      loop();
    },
  };
}
