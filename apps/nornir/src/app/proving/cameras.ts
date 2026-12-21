/**
 * The proving page's two cameras (WP-2.121): the chase camera behind the character, and the free
 * camera (P-019, WP-2.22, D-097) that F9 detaches for debugging, the shell's `FreeCamera` on the
 * engine's `ObserverCamera`.
 *
 * - **Detaching** starts the free camera at the chase camera's eye, direction and field of view,
 *   so the view does not jump; the character stops where it stands (the page stops steering it).
 * - **Returning** (F9 again) glides back to the chase camera's place, which keeps following the
 *   character meanwhile, and hands the view back to it once there: no jump at either end. Farther
 *   than the glide's range it cuts.
 * - **T** brings the character to the ground under the free camera; its chase camera then starts
 *   afresh behind it, and the way back glides there.
 *
 * Headless: tests drive it with the proving ground, the page draws from `view`.
 */
import { DEG, Vec3d } from '@nickelm/wanderglobe/core';
import { ChaseCamera, ObserverCamera } from '@nickelm/wanderglobe/render';
import type { ChaseRig } from '@nickelm/wanderglobe/render';
import { FreeCamera } from '../freeCamera';
import type { BookmarkStorage, CameraPlace } from '../freeCamera';
import type { Intent } from '../input/inputManager';
import type { ProvingGround } from '../../game/proving';

/**
 * The chase rig: the shell's walker rig (`WALKER_RIG` of the engine's reference walker), close
 * behind and a little above the head, rigid, pulled in by the ground; its values copied, so the
 * page does not load the reference walker's module and the world view's layers it imports.
 */
export const PROVING_RIG: ChaseRig = {
  distance: 4.5,
  height: 1.08,
  groundDistance: 4.5,
  groundHeight: 1.08,
  aimAhead: 2.5,
  aimUp: 0.28,
  rotation: 3,
  stretch: 8,
  stretchPerAccel: 0,
  fov: 50 * DEG,
  rigid: true,
  pullIn: true,
  minDistance: 2,
  maxDistance: 25,
};

export type CameraMode = 'chase' | 'free' | 'returning';

/** What the page draws from. */
export interface View {
  eye: Readonly<Vec3d>;
  forward: Readonly<Vec3d>;
  up: Readonly<Vec3d>;
  fov: number;
}

/** What a frame of the free camera asks of the page. */
export interface FreeFrame {
  /** T: the character to the ground under the camera, at its local (x, y) m, facing `heading`. */
  teleport: { x: number; y: number; heading: number } | null;
  /** P: a view to copy (the camera's place), or false. */
  copy: boolean;
}

export class ProvingCameras {
  readonly chase: ChaseCamera;
  readonly observer: ObserverCamera;
  readonly free: FreeCamera;
  private m: CameraMode = 'chase';

  constructor(
    readonly ground: ProvingGround,
    rig: ChaseRig,
    storage: () => BookmarkStorage | null = () => null,
  ) {
    this.chase = new ChaseCamera(ground.radius, rig);
    this.chase.groundAt = (d) => ground.height(d);
    this.chase.stickyLook = true;
    this.observer = new ObserverCamera(ground.radius);
    this.observer.groundAt = (d) => ground.height(d);
    this.free = new FreeCamera(this.observer, storage, () => 'proving');
  }

  get mode(): CameraMode {
    return this.m;
  }

  /** Whether the free camera has the view (flying or gliding back): the character stands. */
  get detached(): boolean {
    return this.m !== 'chase';
  }

  /** The chase camera's place now: where the free camera starts and where it returns. */
  private readonly place = (): CameraPlace => ({
    eye: this.chase.eye,
    forward: this.chase.forward,
    fov: this.chase.fov,
  });

  /** F9: detaches the free camera from the chase camera's view, or starts the way back. */
  toggle(): void {
    if (this.m === 'chase') {
      this.free.enter(this.place());
      this.m = 'free';
    } else if (this.m === 'free') {
      this.m = this.free.returnTo(this.place) ? 'returning' : 'chase';
      if (this.m === 'chase') this.free.leave();
    }
  }

  /** Back to the chase camera at once (a reset). */
  attach(): void {
    if (this.m !== 'chase') this.free.leave();
    this.m = 'chase';
  }

  /**
   * A frame of the free camera, after the chase camera's update: flying on the intent, or the
   * glide back. Nothing in the chase mode.
   */
  frame(intent: Intent, radPerPixel: number, dt: number): FreeFrame {
    const out: FreeFrame = { teleport: null, copy: false };
    if (this.m === 'returning') {
      if (this.free.updateGlide(dt)) {
        this.free.leave();
        this.m = 'chase';
      }
    } else if (this.m === 'free') {
      const ev = this.free.apply(intent, radPerPixel, dt);
      this.observer.update(dt);
      if (ev.teleport) {
        const { x, y } = this.ground.local(this.observer.spot);
        out.teleport = { x, y, heading: this.observer.heading };
      }
      out.copy = ev.copy !== null;
    }
    return out;
  }

  /** The camera the page draws from this frame. */
  get view(): View {
    if (this.m === 'chase') return this.chase;
    const o = this.observer;
    return { eye: o.eye, forward: o.forward, up: o.up, fov: o.fov };
  }
}
