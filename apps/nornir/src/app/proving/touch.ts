/**
 * The proving ground's touch controls (WP-2.143), for a phone or a tablet held either way: what
 * the keys and the mouse do on a desktop. The stick's arithmetic is the shell's
 * (`touchControls.ts`: `stickValue`, its dead zone); the controls are a walker's, not the free
 * camera's, so they are laid out here.
 *
 * - **Move stick** (bottom left): up runs forward, down backpedals, sideways turns the character
 *   at the keys' turn rate; the push sets the speed's and the turn's share. There is no sidestep
 *   on touch (Niklas, 2026-12-21, after playing the proving ground on an iPhone: "I honestly
 *   think that we don't need the strafe in touch mode and instead use the joystick to turn. And
 *   the finger drag on the screen turns the camera?"); A and D still sidestep on the keys.
 * - **Jump** (bottom right, the largest button), **Walk/Run** (toggles, amber while walking)
 *   **Reset** (back to the start) and **Emote** (the menu of actions) above it.
 * - **The view** (the input layer's `ViewGestures`): one finger dragged on the view orbits the
 *   camera round the character, sideways and up and down, without turning it, as the left mouse
 *   button does; once the character moves or turns, the camera eases back behind it. Two fingers
 *   pinch the zoom (WP-2.121). A short tap that hardly moves is a tap: it selects what it lands
 *   on, as a click does (WP-2.126).
 * - **Release.** The window losing focus or the page hiding lets go of the stick and every finger
 *   on the view (WP-2.20's criterion, as the input layer does for keys).
 *
 * Each control captures its own pointer, so both thumbs work at once; touches on the controls
 * never reach the view. Panels follow the visual style's _User Interface_: dark translucent,
 * square corners, amber when active. The shell's walk uses the same controls, with **Map** in
 * Reset's place (WP-2.125a).
 */
import './touch.css';
import type { TouchSteer } from '../input/chaseControls';
import { ViewGestures } from '../input/gestures';
import { stickValue } from '../touchControls';

/** What the controls hand the page each frame: the chase controls' part, and Reset. */
export interface TouchIntent extends TouchSteer {
  reset: boolean;
  actions: boolean;
  taps: { x: number; y: number }[];
}

const STICK = 128;
const KNOB = 54;

export class ProvingTouch {
  readonly intent: TouchIntent = {
    forward: 0,
    turn: 0,
    orbitDx: 0,
    orbitDy: 0,
    zoom: 0,
    jump: false,
    reset: false,
    actions: false,
    run: true,
    orbiting: false,
    taps: [],
  };
  readonly gestures = new ViewGestures();
  private readonly el: HTMLDivElement;
  private readonly runButton: HTMLButtonElement;
  /** Lets go of the stick (its pointer and knob). */
  private releaseStick: () => void = () => undefined;

  constructor(view: HTMLElement, parent: HTMLElement = document.body, first = 'Reset') {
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
    const reset = button(first, 'pg-small', () => (this.intent.reset = true));
    this.runButton = button('Run', 'pg-small', () => {
      this.intent.run = !this.intent.run;
      this.runButton.textContent = this.intent.run ? 'Run' : 'Walk';
      this.runButton.classList.toggle('active', !this.intent.run);
    });
    const jump = button('Jump', 'pg-jump', () => (this.intent.jump = true));
    const actions = button('Emote', 'pg-small', () => (this.intent.actions = true));
    buttons.append(actions, reset, this.runButton, jump);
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
      this.intent.turn = v.right;
      const len = Math.hypot(dx, dy);
      const k = len > travel ? travel / len : 1;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    };
    this.releaseStick = () => {
      id = null;
      this.intent.forward = this.intent.turn = 0;
      knob.style.transform = '';
    };
    const release = (e: PointerEvent) => {
      if (e.pointerId === id) this.releaseStick();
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

    // The view: one finger orbits, two pinch. Mouse pointers are the input layer's.
    const g = this.gestures;
    view.addEventListener('pointerdown', (e) => {
      // Hidden, the view belongs to the map or the free camera.
      if (e.pointerType === 'mouse' || this.el.hidden) return;
      e.preventDefault();
      view.setPointerCapture(e.pointerId);
      g.down(e.pointerId, e.clientX, e.clientY, e.timeStamp / 1000);
    });
    view.addEventListener('pointermove', (e) => g.move(e.pointerId, e.clientX, e.clientY));
    view.addEventListener('pointerup', (e) => g.up(e.pointerId, e.timeStamp / 1000));
    view.addEventListener('pointercancel', (e) => g.up(e.pointerId, e.timeStamp / 1000, true));

    // Switching away mid-movement leaves nothing held.
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.releaseAll();
    });
  }

  /** Lets go of the stick and every finger on the view. */
  releaseAll(): void {
    this.releaseStick();
    this.gestures.release();
  }

  set visible(on: boolean) {
    if (!on && !this.el.hidden) this.releaseAll();
    this.el.hidden = !on;
  }

  /** Reads the intent's edges and motion, clearing them. */
  take(): TouchIntent {
    const g = this.gestures.take();
    const out: TouchIntent = { ...this.intent, ...g, orbiting: this.gestures.orbiting };
    this.intent.jump = this.intent.reset = this.intent.actions = false;
    return out;
  }
}
