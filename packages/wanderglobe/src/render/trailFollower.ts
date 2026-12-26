/**
 * The trails up the peaks as the player goes about a world (WP-2.124a, P-058): asks for those near
 * the place picked on the map or stood at in the view, draws each on the map as it is laid, and
 * takes the laid ones into the view at a cut alone, when the map was open or the eye has jumped, so
 * no trail comes up while the player looks on.
 *
 * One trail at a time is laid while the map is drawn, and behind the walk as many as the profile
 * has workers for: one, and none on a phone.
 */
import { Vec3d } from '../core/vec3d';
import { KM } from '../core/units';
import { TRAIL_REACH, trailDrawn } from '../world/walk';
import type { LaidTrail, PeakTrailLayer } from '../world/walk';

/** Farther than this between two frames of the view the eye has jumped (m). */
const JUMP = 2 * KM;
/** So far from where the trails were last asked for, they are asked for again (m). */
const ASK_AGAIN = 2 * KM;

/** What the follower needs of `WorldScene` and of `WorldMapScene`. */
export interface TrailView {
  /** Called with the eye (planet-centered, m) on every frame, before anything is drawn. */
  onFrame: ((eye: Readonly<Vec3d>) => void) | null;
  addWalks(lines: readonly LaidTrail[]): unknown;
}
export interface TrailMap {
  /** Called on every frame of the map itself, not of the inset. */
  onFrame: (() => void) | null;
  readonly selection: Readonly<Vec3d> | null;
  setTrails(trails: readonly LaidTrail[]): void;
}

export class TrailFollower {
  /** Resolves when the trails of earlier visits are read. */
  readonly ready: Promise<void>;
  /** The trails in the view, and how many the last cut brought and its time (ms). */
  readonly shown = new Set<LaidTrail>();
  readonly lastCut = { trails: 0, ms: 0 };
  /** The view's last eye; null once the map was drawn, so that its next frame is a cut. */
  private eye: Vec3d | null = null;
  private picked: Readonly<Vec3d> | null = null;
  private askedAt: Vec3d | null = null;

  constructor(
    private readonly view: TrailView,
    private readonly map: TrailMap,
    private readonly trails: PeakTrailLayer,
    /** The planet's radius (m). */
    readonly radius: number,
    /** The workers behind the walk (`MemoryBudget.trailWorkers`). */
    private readonly behindWalk: number,
  ) {
    const onMap = () => map.setTrails(trails.laid().filter(trailDrawn));
    onMap();
    trails.onLaid(onMap);
    view.onFrame = (eye) => this.viewFrame(eye);
    map.onFrame = () => this.mapFrame();
    // The trails of earlier visits are there from the first frame after they are read, even where a
    // visit starts in the walk and frames were drawn meanwhile.
    this.ready = trails.restore().then(() => this.cut());
  }

  /** Makes the view's next frame a cut: the player is about to be somewhere else. */
  cut(): void {
    this.eye = null;
  }

  /**
   * Lays the trail up `peak` for a player on the way there, before all others; `cut` brings it into
   * the view when the player goes. `wait` is called where it is not laid yet. Null where the peak has
   * no trail or it could not be laid.
   */
  async arrive(peak: number, wait?: () => void): Promise<LaidTrail | null> {
    if (this.trails.peek(peak) === undefined) wait?.();
    try {
      return await this.trails.trail(peak);
    } catch {
      return null;
    }
  }

  private mapFrame(): void {
    this.eye = null;
    this.trails.pace = 1;
    const at = this.map.selection;
    if (at && at !== this.picked) this.ask(at);
    this.picked = at;
  }

  private viewFrame(eye: Readonly<Vec3d>): void {
    this.trails.pace = this.behindWalk;
    const cut = !this.eye || this.eye.distanceTo(eye) > JUMP;
    (this.eye ??= new Vec3d()).copy(eye);
    if (cut) this.show();
    // From high up there is no one place whose trails would be next.
    if (eye.length() - this.radius > TRAIL_REACH) return;
    const at = eye.clone().normalize();
    if (cut || !this.askedAt || this.askedAt.distanceTo(at) * this.radius > ASK_AGAIN) this.ask(at);
  }

  private ask(at: Readonly<Vec3d>): void {
    this.askedAt = new Vec3d(at.x, at.y, at.z);
    this.trails.near(at);
  }

  /** Takes the trails laid since the last cut into the view. */
  private show(): void {
    const t = performance.now();
    const add = this.trails.laid().filter((trail) => trailDrawn(trail) && !this.shown.has(trail));
    if (add.length === 0) return;
    this.view.addWalks(add);
    for (const trail of add) this.shown.add(trail);
    this.lastCut.trails = add.length;
    this.lastCut.ms = performance.now() - t;
  }

  /** Ends the laying with its world; the next one's follower takes the frames over. */
  dispose(): void {
    this.view.onFrame = null;
    this.map.onFrame = null;
    this.map.setTrails([]);
    this.trails.dispose();
  }
}
