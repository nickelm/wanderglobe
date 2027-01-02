/**
 * How a wolf is drawn on the proving ground (WP-2.127): a small interface between the wolves'
 * rules and a figure, so the figure can change without touching the rules (D-054's rule: the
 * rules lead, the animation follows). Two figures implement it: the blocky stand-in
 * (`blockyWolf.ts`, the page's own flat-shaded boxes, as the dummies are, D-826) and Quaternius's
 * animated wolf (`gltfWolf.ts`, D-709), which the page loads at run time.
 *
 * The host (`ProvingWolves`) places each view's `root` at the wolf's feet, relative to the eye
 * (Rule 4), turned to its heading, in the page's model frame: +x forward, +y up, +z right. Each
 * frame it hands the view the wolf's pose (`update`), and the moments the rules announce as
 * cues (`cue`): a bite's wind-up (with its duration), the bite, a hit taken, the
 * howl, fleeing and death. Once a dead wolf's figure has faded, `done` is true and the host
 * disposes it.
 *
 * A wolf that is not a varg (the jättevarg, WP-2.161) is the same figure with another look
 * (`look`): larger, in a coat of its own. The figure scales itself inside its `root`, so what
 * the host hangs from the root keeps its own size.
 */
import type { Group } from 'three/webgpu';
import type { RestActivity, Wolf, WolfState } from '../../game/wolves';

/** What a figure needs to know of its wolf each frame. */
export interface WolfPose {
  state: WolfState;
  activity: RestActivity;
  /** Horizontal speed (m/s) and distance run (m), for the gait. */
  speed: number;
  walked: number;
  /** Slowed by _Hamstring cut_. */
  slowed: boolean;
  /** How far it is from the eye (m), as of the last frame: what is far off is drawn for less. */
  away?: number;
}

/** A moment the rules announce. */
export type WolfCue =
  | { type: 'windup'; duration: number }
  | { type: 'bite' }
  | { type: 'hit' }
  | { type: 'howl' }
  | { type: 'flee' }
  | { type: 'death' };

/** How a wolf's figure differs from a varg's: its size against it, and its coat's two colors. */
export interface WolfLook {
  /** The body against a varg's (1.9 m from nose to tail's tip). */
  size: number;
  /** The fur and its paler parts (sRGB hex); left out, the varg's grey. */
  coat?: { main: number; light: number };
}

/** The jättevarg's coat: near black, with a cold grey where a varg is pale. */
export const JATTEVARG_COAT = { main: 0x3a373b, light: 0x6c676a };

export interface WolfView {
  /** Placed by the host at the feet, turned to the heading; the target's ring hangs from it. */
  readonly root: Group;
  /** Makes the figure a wolf of another look; called once, before the first `update`. */
  look?(l: WolfLook): void;
  /** Advances the figure by `dt` seconds of the page, posed as `pose`. */
  update(pose: WolfPose, dt: number): void;
  cue(c: WolfCue): void;
  /** True once a dead wolf's figure has toppled and faded. */
  readonly done: boolean;
  /** Triangles drawn, for the readout. */
  readonly triangles: number;
  dispose(): void;
}

/** Makes a wolf's figure. */
export type WolfViewFactory = (wolf: Wolf) => WolfView;

/** A lean or a shift on a spring: it follows `target`, and an impulse throws it. */
export class Spring {
  x = 0;
  v = 0;
  target = 0;
  constructor(
    private readonly k = 160,
    private readonly c = 14,
  ) {}
  step(dt: number): void {
    const n = Math.ceil(dt * 120);
    const h = dt / Math.max(1, n);
    for (let i = 0; i < n; i++) {
      const a = this.k * (this.target - this.x) - this.c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
  }
}

/** Death: the figure topples over this long (s), lies still, then fades over `FADE` (s). */
export const TOPPLE = 0.6;
export const LIE = 0.9;
export const FADE = 1.4;
