import { useCallback, useEffect, useRef, useState } from "react";

import { prefersCalm } from "@/ui/format";

import { READ_DELAY, ROLE_CYCLE, TOTAL_MS, UPLOAD_MS } from "./data";

/** The tab's phases: the CV on file, a new one being sent, being read, read and waiting to be saved */
export type Phase = "rest" | "up" | "read" | "new";

type Clock = { t: number; done: boolean; doneAt: number; now: number };

export function ease(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function toTop() {
  window.scrollTo({ top: 0, behavior: prefersCalm() ? "auto" : "smooth" });
}

/**
 * The showing of the reading: a clock over the six rules; meanwhile the title's pill tries roles, then lands on the CV's own
 * (`finalRole`: of the CV on file). The first run starts it on entry. The app's tab opens on what is already known; only a
 * new CV sets the reading going, once it has reached the server and its upload was shown for a set least time.
 */
export function useReading(app: boolean, finalRole: string) {
  const [clock, setClock] = useState<Clock>({ t: 0, done: false, doneAt: 0, now: 0 });
  const [role, setRole] = useState(app ? finalRole : ROLE_CYCLE[0]);
  // The role a reading lands on: the CV's on file, or a newer CV's once that one is being read
  const final = useRef({ stored: finalRole, newer: null as string | null });
  final.current.stored = finalRole;
  const [phase, setPhase] = useState<Phase>("rest");
  const [up, setUp] = useState(0);
  // Counts the times the page on the sheet was swapped; its parity restarts the page's entrance
  const [swap, setSwap] = useState(0);
  const timers = useRef<{ clock?: number; spin?: number; up?: number }>({});

  const stop = useCallback(() => {
    window.clearInterval(timers.current.clock);
    window.clearInterval(timers.current.spin);
    window.clearInterval(timers.current.up);
  }, []);

  const run = useCallback(
    (wait: number = READ_DELAY) => {
      window.clearInterval(timers.current.clock);
      window.clearInterval(timers.current.spin);
      const start = Date.now() + wait;
      let k = 0;
      let doneAt = 0;
      setClock({ t: 0, done: false, doneAt: 0, now: 0 });
      setRole(ROLE_CYCLE[0]);
      timers.current.spin = window.setInterval(() => {
        k += 1;
        setRole(ROLE_CYCLE[k % ROLE_CYCLE.length]);
      }, 660);
      timers.current.clock = window.setInterval(() => {
        const now = Date.now();
        const t = Math.max(0, now - start);
        if (!doneAt && t >= TOTAL_MS) {
          window.clearInterval(timers.current.spin);
          doneAt = now;
          setRole(final.current.newer ?? final.current.stored);
          setClock({ t: TOTAL_MS, done: true, doneAt: now, now });
          if (app) setPhase("new");
        } else if (!doneAt) {
          setClock((c) => ({ ...c, t }));
        } else {
          // A little longer, so what counts up after the reading (the years) can finish
          setClock((c) => ({ ...c, now }));
          if (now - doneAt > 1200) window.clearInterval(timers.current.clock);
        }
      }, 45);
    },
    [app],
  );

  /**
   * A newer CV is on its way to take the place of the one on file. `sent` settles when the server has read it, with the
   * role that CV gives (or it would not take the file): the reading starts only then, and never before the upload was shown
   * for its least time. `onRefused` is called as the sheet goes back to the CV on file.
   */
  const upload = useCallback(
    (sent: Promise<string>, onRefused: (why: unknown) => void) => {
      window.clearInterval(timers.current.up);
      const t0 = Date.now();
      let landed = false;
      let refused: { why: unknown } | null = null;
      sent.then(
        (newRole) => {
          final.current.newer = newRole;
          landed = true;
        },
        (why: unknown) => (refused = { why }),
      );
      setPhase("up");
      setUp(0);
      toTop();
      timers.current.up = window.setInterval(() => {
        const k = Math.min(1, (Date.now() - t0) / UPLOAD_MS);
        if (refused && k >= 0.6) {
          window.clearInterval(timers.current.up);
          setPhase("rest");
          setUp(0);
          onRefused(refused.why);
          return;
        }
        if (k < 1 || !landed) {
          // Short of the end until the server has answered
          setUp(Math.min(landed ? 100 : 96, Math.round(ease(k) * 100)));
          return;
        }
        window.clearInterval(timers.current.up);
        setPhase("read");
        setUp(100);
        setSwap((s) => s + 1);
        run(350);
      }, 45);
    },
    [run],
  );

  /** Back to the CV on file, whatever the new one was doing */
  const keep = useCallback(() => {
    stop();
    final.current.newer = null;
    setPhase("rest");
    setSwap((s) => s + 1);
    toTop();
  }, [stop]);

  useEffect(() => {
    if (!app) run();
    return stop;
  }, [app, run, stop]);

  // In the tab, the CV on file (and the one still being sent over it) is shown as read
  const instant = app && (phase === "rest" || phase === "up");
  return {
    phase,
    up,
    swap,
    role: instant ? finalRole : role,
    t: instant ? TOTAL_MS : clock.t,
    done: instant || clock.done,
    /** Time since the reading ended; the tab never counts up */
    since: app ? 99999 : clock.done ? clock.now - clock.doneAt : 0,
    run,
    upload,
    keep,
  };
}
