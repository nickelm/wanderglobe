/**
 * The character's controls in the chase view (P-019, D-090, D-097, D-699; WP-2.121): what one
 * frame of the input layer's intent, and of a touch screen's controls, does to the character
 * and its chase camera. The shell's walk and the proving page run the same code, so a binding
 * behaves alike in both.
 *
 * - **Movement.** W and S (or the arrows) move, A and D sidestep, Q and E (or the arrows) turn;
 *   Shift toggles walk and run, run by default; Num Lock or a side button toggles autorun, which
 *   W or S cancels; both mouse buttons held move forward; Space jumps. A fallen character
 *   (`still`) stands still and does not turn.
 * - **Touch** (Niklas, 2026-12-21, after playing the proving ground on an iPhone): the stick's
 *   up and down move forward and back and its sideways push turns the character, at the keys'
 *   turn rate scaled by the push; there is no sidestep on touch. One finger dragged on the view
 *   orbits the camera, as a left drag does; two fingers pinch the zoom.
 * - **Right drag** is mouselook: the character's heading follows the mouse, first swinging to
 *   where an orbit left the camera (as in the reference game), and the vertical motion tilts the
 *   camera alone.
 * - **Left drag** orbits the camera round the character without turning it. Left orbited, the
 *   camera eases back behind the character as it moves (`follow` `moving`, the default; a turn by
 *   the touch stick counts as moving, so a phone player never steers the camera back by hand:
 *   Niklas, 2026-12-21, "Yes, ease the camera back behind the character"),
 *   also a moment after the drag ends while it stands (`always`), or never (`never`); F8 switches
 *   between `moving` and `never` (D-097).
 * - **Zoom.** The wheel, one notch a step, or a pinch.
 * - **Led.** While the character goes after somebody by itself (`led`: _Stick_, _Follow_), a right drag
 *   orbits as a left one does. After a turn on the spot (`turned`: _Face_) the camera stays a moment
 *   where it was and then swings behind, unless it is told never to.
 * - **Backspace** puts the camera back behind the character, its zoom at the rig's.
 * - **Clicks.** A left click on the view (a press that moved less than the input layer's
 *   `CLICK_SLOP` before its release, so a drag never counts) and a touch screen's tap are
 *   handed back as picks: the page selects what they land on.
 *
 * Headless: the character and the camera come in through two small interfaces, so tests drive it
 * with plain objects; the engine's `ChaseCamera` and Nornir's controller satisfy them.
 */
import type { Intent } from './inputManager';

/** When an orbit left in place eases back behind the character. */
export type CameraFollow = 'always' | 'moving' | 'never';

/** With `always`, a standing character's camera eases back this long after an orbit ends (s). */
export const FOLLOW_DELAY = 1.5;
/** The ease's time constant (s): an orbit is mostly gone after a second of walking. */
export const FOLLOW_EASE = 0.3;

/** The chase camera's part the controls drive (the engine's `ChaseCamera`). */
export interface ChaseView {
  /** The orbit's yaw off straight behind (rad). */
  lookYaw: number;
  /** Whether an orbit is held now (the camera keeps it while held). */
  lookHeld: boolean;
  look(dx: number, dy: number, radPerPixel: number): void;
  zoomBy(steps: number): void;
  resetView(): void;
}

/** The character the controls turn (the controller, or the shell's walker). */
export interface Turnable {
  turn(rad: number): void;
}

/** What a touch screen's controls add in a frame (the proving page's `ProvingTouch`). */
export interface TouchSteer {
  /** The stick, −1..1 each: up moves forward, sideways turns (clockwise positive). */
  forward: number;
  turn: number;
  /** One finger dragged on the view (px): orbits the camera, as a left drag. */
  orbitDx: number;
  orbitDy: number;
  /** Pinch, in wheel steps: positive zooms out. */
  zoom: number;
  jump: boolean;
  /** The Walk/Run button's state: false walks. */
  run: boolean;
  /** Whether a finger holds an orbit now. */
  orbiting: boolean;
  /** Taps on the view (client px). */
  taps: readonly { x: number; y: number }[];
}

/** A frame's options. */
export interface ControlsFrame {
  /** The frame's time (s). */
  dt: number;
  /** Radians per pixel of a drag: the vertical field of view over the view's height. */
  radPerPixel: number;
  /** Whether a left drag holds an orbit now (`InputManager.orbiting`). */
  orbiting: boolean;
  touch?: TouchSteer | null;
  /** The character cannot act (fallen): no movement, turn or jump; the camera still moves. */
  still?: boolean;
  /** The character steers itself: the mouse turns the camera alone. */
  led?: boolean;
}

/** What the character is asked to do this frame, and what the page acts on. */
export interface Steer {
  /** −1..1: forward positive. */
  forward: number;
  /** −1..1: right positive. */
  sidestep: number;
  /** −1..1: clockwise positive. */
  turn: number;
  run: boolean;
  /** A jump asked for this frame (an edge). */
  jump: boolean;
  /** Left clicks and taps on the view (client px): the page selects what each lands on. */
  picks: { x: number; y: number }[];
  /** The follow mode F8 switched to this frame, else null. */
  followChanged: CameraFollow | null;
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

export class ChaseControls {
  follow: CameraFollow = 'moving';
  /** Time since an orbit was last held (s). */
  private sinceOrbit = Infinity;
  /** Whether the camera swings behind a character that stands. */
  private swings = false;

  /** The character turned on the spot by `by` rad: the camera comes after it. */
  turned(by: number, chase: ChaseView): void {
    const yaw = chase.lookYaw - by;
    chase.lookYaw = yaw - 2 * Math.PI * Math.round(yaw / (2 * Math.PI));
    this.swings = this.follow !== 'never';
  }

  /** Applies one frame to `character` and `chase`; returns what the character is asked to do. */
  frame(intent: Intent, f: ControlsFrame, character: Turnable, chase: ChaseView): Steer {
    const t = f.touch ?? null;
    const still = f.still === true;
    const steer: Steer = {
      forward: still ? 0 : clamp1(intent.forward + (t?.forward ?? 0)),
      sidestep: still ? 0 : intent.sidestep,
      turn: still ? 0 : clamp1(intent.turn + (t?.turn ?? 0)),
      run: intent.run && (t?.run ?? true),
      jump: !still && (intent.pressed.has('jump') || (t?.jump ?? false)),
      picks: [
        ...intent.clicks.filter((k) => k.button === 0).map((k) => ({ x: k.x, y: k.y })),
        ...(t?.taps ?? []),
      ],
      followChanged: null,
    };
    const rpp = f.radPerPixel;
    // Mouselook: the heading follows, first swinging to where an orbit left the camera.
    const { dx: lookDx, dy: lookDy } = intent.look;
    if ((lookDx || lookDy) && f.led) chase.look(lookDx, lookDy, rpp);
    else if ((lookDx || lookDy) && !still) {
      if (chase.lookYaw !== 0) {
        character.turn(chase.lookYaw);
        chase.lookYaw = 0;
      }
      character.turn(lookDx * rpp);
      chase.look(0, lookDy, rpp);
    }
    const orbitDx = intent.orbit.dx + (t?.orbitDx ?? 0);
    const orbitDy = intent.orbit.dy + (t?.orbitDy ?? 0);
    if (orbitDx || orbitDy) chase.look(orbitDx, orbitDy, rpp);
    const zoom = intent.zoom + (t?.zoom ?? 0);
    if (zoom) chase.zoomBy(zoom);
    if (intent.pressed.has('resetCamera')) chase.resetView();
    if (intent.pressed.has('snapback')) {
      this.follow = this.follow === 'never' ? 'moving' : 'never';
      steer.followChanged = this.follow;
    }
    // An orbit left in place eases back behind the character (the pitch stays).
    const orbiting = f.orbiting || (t?.orbiting ?? false);
    this.sinceOrbit = orbiting ? 0 : this.sinceOrbit + f.dt;
    const moving =
      f.led || steer.forward !== 0 || steer.sidestep !== 0 || (!still && (t?.turn ?? 0) !== 0);
    const follow =
      this.follow === 'always'
        ? moving || this.sinceOrbit > FOLLOW_DELAY
        : this.follow === 'moving' && moving;
    if (orbiting) this.swings = false;
    if (!orbiting && (follow || this.swings) && chase.lookYaw !== 0) {
      chase.lookYaw *= Math.exp(-f.dt / FOLLOW_EASE);
      if (Math.abs(chase.lookYaw) < 1e-4) chase.lookYaw = 0;
    }
    if (chase.lookYaw === 0) this.swings = false;
    chase.lookHeld = orbiting;
    return steer;
  }
}
