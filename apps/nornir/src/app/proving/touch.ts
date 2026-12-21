/**
 * The proving ground's touch controls (WP-2.143), for a phone or a tablet held either way: what
 * the keys and the mouse do on a desktop. The stick's arithmetic is the shell's
 * (`touchControls.ts`: `stickValue`, its dead zone); the controls are a walker's, not the free
 * camera's, so they are laid out here.
 *
 * - **Move stick** (bottom left): up runs forward, sideways sidesteps, down backpedals; the push
 *   sets the speed's share.
 * - **Jump** (bottom right, the largest button), **Walk/Run** (toggles, amber while walking)
 *   and **Reset** (back to the start) above it.
 * - **The view.** One finger dragged on the view turns the character (sideways) and tilts the
 *   camera (up and down), as the right mouse button does; two fingers pinch the zoom. A short tap
 *   that hardly moves is a tap: it selects what it lands on, as a click does (WP-2.126).
 *
 * Each control captures its own pointer, so both thumbs work at once; touches on the controls
 * never reach the view. Panels follow the visual style's _User Interface_: dark translucent,
 * square corners, amber when active.
 */
import { stickValue } from '../touchControls';

/** What the controls hand the page each frame. */
export interface TouchIntent {
  forward: number;
  right: number;
  /** View drag since the last read (px). */
  lookDx: number;
  lookDy: number;
  /** Pinch since the last read: positive zooms out (wheel steps). */
  zoom: number;
  jump: boolean;
  reset: boolean;
  run: boolean;
  /** Taps on the view since the last read (client px). */
  taps: { x: number; y: number }[];
}

/** A touch that moves less than this (px) and lifts within TAP_TIME (s) is a tap. */
export const TAP_SLOP = 12;
export const TAP_TIME = 0.35;

const STICK = 128;
const KNOB = 54;

export class ProvingTouch {
  readonly intent: TouchIntent = {
    forward: 0,
    right: 0,
    lookDx: 0,
    lookDy: 0,
    zoom: 0,
    jump: false,
    reset: false,
    run: true,
    taps: [],
  };
  private readonly el: HTMLDivElement;
  private readonly runButton: HTMLButtonElement;
  private readonly fingers = new Map<
    number,
    { x: number; y: number; x0: number; y0: number; t0: number; moved: number }
  >();
  /** Whether more than one finger has been down since the view was last empty: no tap then. */
  private multi = false;
  private pinch = 0;

  constructor(view: HTMLElement, parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.className = 'pg-touch';

    const stick = document.createElement('div');
    stick.className = 'pg-stick';
    const knob = document.createElement('div');
    knob.className = 'pg-knob';
    stick.appendChild(knob);

    const buttons = document.createElement('div');
    buttons.className = 'pg-buttons';
    const button = (label: string, cls: string, act: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = label;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        act();
      });
      return b;
    };
    const reset = button('Reset', 'pg-small', () => (this.intent.reset = true));
    this.runButton = button('Run', 'pg-small', () => {
      this.intent.run = !this.intent.run;
      this.runButton.textContent = this.intent.run ? 'Run' : 'Walk';
      this.runButton.classList.toggle('active', !this.intent.run);
    });
    const jump = button('Jump', 'pg-jump', () => (this.intent.jump = true));
    buttons.append(reset, this.runButton, jump);
    this.el.append(stick, buttons);
    parent.appendChild(this.el);

    const travel = (STICK - KNOB) / 2;
    let id: number | null = null;
    const move = (e: PointerEvent) => {
      const r = stick.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const v = stickValue(dx, dy, travel);
      this.intent.forward = v.forward;
      this.intent.right = v.right;
      const len = Math.hypot(dx, dy);
      const k = len > travel ? travel / len : 1;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    };
    const release = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      this.intent.forward = this.intent.right = 0;
      knob.style.transform = '';
    };
    stick.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      move(e);
      e.preventDefault();
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId === id) move(e);
    });
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);
    stick.addEventListener('lostpointercapture', release);

    // The view: one finger looks, two pinch. Mouse pointers are the input layer's.
    view.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      view.setPointerCapture(e.pointerId);
      this.fingers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        x0: e.clientX,
        y0: e.clientY,
        t0: e.timeStamp,
        moved: 0,
      });
      if (this.fingers.size > 1) this.multi = true;
      this.pinch = this.spread();
    });
    view.addEventListener('pointermove', (e) => {
      const f = this.fingers.get(e.pointerId);
      if (!f) return;
      f.moved += Math.abs(e.clientX - f.x) + Math.abs(e.clientY - f.y);
      if (this.fingers.size === 1) {
        this.intent.lookDx += e.clientX - f.x;
        this.intent.lookDy += e.clientY - f.y;
      }
      f.x = e.clientX;
      f.y = e.clientY;
      if (this.fingers.size === 2) {
        const s = this.spread();
        // About one wheel step per 12% of spread.
        if (this.pinch > 0 && s > 0) this.intent.zoom += Math.log(this.pinch / s) / Math.log(1.12);
        this.pinch = s;
      }
    });
    const lift = (e: PointerEvent, cancelled: boolean) => {
      const f = this.fingers.get(e.pointerId);
      this.fingers.delete(e.pointerId);
      if (
        f &&
        !cancelled &&
        !this.multi &&
        f.moved < TAP_SLOP &&
        (e.timeStamp - f.t0) / 1000 < TAP_TIME
      )
        this.intent.taps.push({ x: f.x0, y: f.y0 });
      if (this.fingers.size === 0) this.multi = false;
      this.pinch = this.spread();
    };
    view.addEventListener('pointerup', (e) => lift(e, false));
    view.addEventListener('pointercancel', (e) => lift(e, true));
  }

  set visible(on: boolean) {
    this.el.hidden = !on;
  }

  /** The two fingers' distance (px), 0 unless two are down. */
  private spread(): number {
    if (this.fingers.size !== 2) return 0;
    const [a, b] = [...this.fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /** Reads the intent's edges and motion, clearing them. */
  take(): TouchIntent {
    const out = { ...this.intent };
    this.intent.taps = [];
    this.intent.lookDx = this.intent.lookDy = this.intent.zoom = 0;
    this.intent.jump = this.intent.reset = false;
    return out;
  }
}
