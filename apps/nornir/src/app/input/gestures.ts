/**
 * Gestures on a touch screen's view (WP-2.143, WP-2.126, WP-2.121): the fingers that land on the
 * view, not on a control, read as the mouse's drags and clicks.
 *
 * - **One finger** dragged orbits the camera round the character without turning it, sideways and
 *   up and down, as the left mouse button does (`orbit`; Niklas, 2026-12-21, after playing the
 *   proving ground on an iPhone: "the finger drag on the screen turns the camera").
 * - **Two fingers** pinch the zoom, about one wheel step per PINCH_STEP of spread.
 * - **A tap** (one finger, moved less than TAP_SLOP px and lifted within TAP_TIME s, no second
 *   finger meanwhile) selects what it lands on, as a click does; a drag is never a tap.
 * - **Release.** `release` forgets every finger without a tap (the window lost focus, the page
 *   hid): nothing stays held.
 *
 * Headless: the page feeds it pointer ids, positions (client px) and times (s).
 */

/** A touch that moves less than this (px, summed) and lifts within TAP_TIME (s) is a tap. */
export const TAP_SLOP = 12;
export const TAP_TIME = 0.35;
/** The spread's factor for one wheel step of zoom. */
export const PINCH_STEP = 1.12;

/** What the fingers did since the last read. */
export interface GestureDelta {
  orbitDx: number;
  orbitDy: number;
  /** Wheel steps: positive zooms out (the fingers closed). */
  zoom: number;
  taps: { x: number; y: number }[];
}

interface Finger {
  x: number;
  y: number;
  x0: number;
  y0: number;
  t0: number;
  moved: number;
}

export class ViewGestures {
  private readonly fingers = new Map<number, Finger>();
  /** Whether more than one finger has been down since the view was last empty: no tap then. */
  private multi = false;
  private out: GestureDelta = ViewGestures.empty();

  private static empty(): GestureDelta {
    return { orbitDx: 0, orbitDy: 0, zoom: 0, taps: [] };
  }

  /** Fingers on the view now. */
  get count(): number {
    return this.fingers.size;
  }

  /** Whether one finger holds an orbit now. */
  get orbiting(): boolean {
    return this.fingers.size === 1;
  }

  down(id: number, x: number, y: number, t: number): void {
    this.fingers.set(id, { x, y, x0: x, y0: y, t0: t, moved: 0 });
    if (this.fingers.size > 1) this.multi = true;
  }

  move(id: number, x: number, y: number): void {
    const f = this.fingers.get(id);
    if (!f) return;
    const pair = this.fingers.size === 2 ? this.pair() : null;
    f.moved += Math.abs(x - f.x) + Math.abs(y - f.y);
    if (this.fingers.size === 1) {
      this.out.orbitDx += x - f.x;
      this.out.orbitDy += y - f.y;
    }
    f.x = x;
    f.y = y;
    if (pair) {
      const now = this.pair();
      if (pair.spread > 0 && now.spread > 0)
        this.out.zoom += Math.log(pair.spread / now.spread) / Math.log(PINCH_STEP);
    }
  }

  /** A finger lifted at time `t` (s); `cancelled` (the browser took it) is never a tap. */
  up(id: number, t: number, cancelled = false): void {
    const f = this.fingers.get(id);
    this.fingers.delete(id);
    if (f && !cancelled && !this.multi && f.moved < TAP_SLOP && t - f.t0 < TAP_TIME)
      this.out.taps.push({ x: f.x0, y: f.y0 });
    if (this.fingers.size === 0) this.multi = false;
  }

  /** Forgets every finger, with no tap. */
  release(): void {
    this.fingers.clear();
    this.multi = false;
  }

  /** What the fingers did since the last read; clears it. */
  take(): GestureDelta {
    const out = this.out;
    this.out = ViewGestures.empty();
    return out;
  }

  /** The two fingers' spread. */
  private pair(): { spread: number } {
    const [a, b] = [...this.fingers.values()];
    return { spread: Math.hypot(a.x - b.x, a.y - b.y) };
  }
}
