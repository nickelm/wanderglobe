/**
 * The paths as the player goes about a world: the footpaths and game trails laid after it opened
 * (WP-2.174b, P-058, `PathLayer`) and the trails up the peaks (WP-2.124a, `PeakTrailLayer`). It asks
 * for those near the place picked on the map or stood at in the view, draws each on the map as it is
 * laid, and takes the laid ones into the view in one takeover (`WorldScene.addWalks`).
 *
 * - **When the view takes them.** At a cut alone, when the map was open or the eye has jumped, so no
 *   path comes up while the player looks on. A cut near the ground waits until the paths of the nine
 *   level-5 tiles round the place are laid, under a cover (`cover`), with every worker. The view gets
 *   what is laid within `SHOWN` of the place, not a world's: 600,000 segments take seconds to list.
 * - **The ground.** A cut to where a body stands stays covered until the ground round it is final
 *   (`TrailView.standsAt`), for at most `GROUND_PATIENCE`. While the cover is on, the view builds in a
 *   hurry, and no path is laid that nobody waits for; behind the walk the laying makes no tile while
 *   one is missing round the eye.
 * - **At the edge.** Where the nearest path the view does not show is less than `EDGE` off, the next
 *   ones are taken under the same cover, briefly where they are laid. A free camera is not covered:
 *   what is laid comes at that distance, where no path is seen.
 * - **What is laid meanwhile.** While the map is drawn, paths with every worker and one trail at a
 *   time; behind the walk as many workers as the profile has for it: one, and none on a phone. The
 *   footpaths go first there, since the trails' searches read them; a trail whose own are laid is
 *   laid when nothing is left of them.
 * - **Old ways** (WP-3.8b, `setOldWays`): the roads nobody keeps up that a host lays, by a layer of their
 *   own. Those round the player are laid as the player comes near and taken into the view with the
 *   paths, under the same cover; nothing lays the rest of the world's, and the map does not show them.
 * - **On the map.** The lines of the paths laid since come every `REDRAW` while it is open. The
 *   straight dashes of the rest are made again more seldom (`DASHES`), since a world with its tracks
 *   has some 20,000 of them; till then a dash lies beside its path's line.
 */
import { Vec3d } from '../core/vec3d';
import { KM } from '../core/units';
import type { Alignments } from '../world/networks/alignments';
import type { LinkTask } from '../world/networks/link';
import type { PathLayer } from '../world/networks/pathLayer';
import type { OldLine } from './world/infra/infraScene';
import { TRAIL_REACH, trailDrawn } from '../world/walk';
import type { LaidTrail, PeakTrailLayer } from '../world/walk';

/** Farther than this between two frames of the view the eye has jumped (m). */
const JUMP = 2 * KM;
/** So far from where the paths were last asked for, they are asked for again (m). */
const ASK_AGAIN = 2 * KM;
/** How far round a place the view takes the paths there are (m): two hours at a run. */
export const SHOWN = 60 * KM;
/** Nearer than this to a path the view does not show, it takes the next ones (m, P-058). */
export const EDGE = 5 * KM;
/** How far the eye goes between two looks at the edge (m). */
const LOOK = 250;
/** The time between two lots of lines on the open map (ms). */
const REDRAW = 5000;
/** The time between two looks at which dashes are left, while paths are being laid (ms). */
const DASHES = 30_000;
/** The longest a player waits under the cover (ms), and the time after it before the edge asks again. */
const PATIENCE = 20_000;
const REST = 60_000;
/** The longest the cover waits for the ground round the player to stand still (ms). */
const GROUND_PATIENCE = 45_000;
const GROUND_LINE = 'Laying the ground…';
/** The cover's line while the fine ground's kernel compiles: the wait has no limit, since it ends. */
const COMPILING_LINE = 'Preparing the ground for this machine…';
/**
 * While the map is drawn the paths' tiles take turns with its frames on the one GPU: after each call
 * the map gets this many frames, none longer than this (ms).
 */
const MAP_FRAMES = { between: 2, light: 45 } as const;
/** Frames the cover stays after a takeover, while its uploads and the first tiles are done. */
const SETTLE = 3;

/** What the follower needs of `WorldScene` and of `WorldMapScene`. */
export interface TrailView {
  /** Called with the eye (planet-centered, m) on every frame, before anything is drawn. */
  onFrame: ((eye: Readonly<Vec3d>) => void) | null;
  addWalks(
    lines: readonly LaidTrail[],
    paths?: Alignments | null,
    old?: readonly OldLine[],
  ): unknown;
  /** The camera that draws: only one that follows a body on the ground is covered at the edge. */
  readonly cameraMode?: string;
  /** Whether the ground round `d` (unit) is what stays there. */
  standsAt?(d: Readonly<Vec3d>): boolean;
  /** Nothing of the view is seen: it may build for longer in a frame. */
  hurry?: boolean;
  /** Whether ground round the eye is missing. */
  readonly groundMissing?: boolean;
  /** Whether the fine ground cannot be drawn yet: its kernel compiles. */
  readonly groundCompiling?: boolean;
}
export interface TrailMap {
  /** Called on every frame of the map itself, not of the inset. */
  onFrame: (() => void) | null;
  readonly selection: Readonly<Vec3d> | null;
  setTrails(trails: readonly LaidTrail[]): void;
  addPaths?(al: Alignments): void;
  setUnlaid?(tasks: readonly LinkTask[]): void;
}

export interface FollowerOptions {
  /** The planet's radius (m). */
  radius: number;
  /** The workers behind the walk (`MemoryBudget.trailWorkers`). */
  behindWalk: number;
  /** The workers that lay footpaths while the map is open. */
  onMap?: number;
  /** Lays the footpaths and game trails; null where the world opened with them. */
  paths?: PathLayer | null;
  /** Covers the view while its paths are laid, with a line to say so; null takes the cover off. */
  cover?: (line: string | null) => void;
  now?: () => number;
}

/** The old ways of a host. */
export interface FollowedOldWays {
  paths: PathLayer;
  /** What is left of the ways of a part that the view takes. */
  lines(part: Alignments): readonly OldLine[];
}

/** A place whose paths the view waits for. */
interface Arrival {
  at: Vec3d;
  /** They are laid, or given up on. */
  ready: boolean;
  covered: boolean;
  /** A cut: the cover also waits for the ground there. At the edge the ground is under the feet. */
  cut: boolean;
  since: number;
  /** Frames since the takeover; −1 before it. */
  frames: number;
  /** The cover says that the ground's kernel compiles: since when (ms), and the second it shows. */
  compiling?: { from: number; shown: number };
}

export class TrailFollower {
  /** Resolves when the trails of earlier visits are read. */
  readonly ready: Promise<void>;
  /** The trails in the view, and what the last takeover brought and its time (ms). */
  readonly shown = new Set<LaidTrail>();
  readonly lastCut = { trails: 0, paths: 0, ms: 0 };
  /** The planet's radius (m). */
  readonly radius: number;
  /** The view's last eye; null once the map was drawn, so that its next frame is a cut. */
  private eye: Vec3d | null = null;
  private picked: Readonly<Vec3d> | null = null;
  private askedAt: Vec3d | null = null;
  private lookedAt: Vec3d | null = null;
  private arrival: Arrival | null = null;
  private restUntil = -Infinity;
  /** How many of the paths' lines the map has, and when it got the last. */
  private onMapDone = 0;
  private drawnAt = -Infinity;
  /** How many of the paths have no dash any more, and since when. */
  private undashed = -1;
  private dashedAt = -Infinity;
  /** How many paths were laid when the trails were last looked at again. */
  private trailsAt = 0;
  private readonly paths: PathLayer | null;
  private old: FollowedOldWays | null = null;
  /** The old ways came in the middle of a walk: they bring no cover before those near it are laid. */
  private oldHeld = false;
  private readonly now: () => number;
  private wasLaying = false;
  /** When the map last drew a frame, and its light ones since the last tiles; −1 off the map. */
  private mapAt = -1;
  private light = 0;
  private over = false;

  constructor(
    private readonly view: TrailView,
    private readonly map: TrailMap,
    private readonly trails: PeakTrailLayer | null,
    private readonly o: FollowerOptions,
  ) {
    this.radius = o.radius;
    this.paths = o.paths ?? null;
    this.trailsAt = this.paths?.done ?? 0;
    if (this.paths) {
      this.paths.hold = () => view.groundMissing ?? false;
      this.paths.spare = () => this.mapSpares();
    }
    this.now = o.now ?? (() => performance.now());
    if (trails) {
      const onMap = () => map.setTrails(trails.laid().filter(trailDrawn));
      onMap();
      trails.onLaid(onMap);
    }
    this.drawPaths();
    this.drawDashes();
    view.onFrame = (eye) => this.viewFrame(eye);
    map.onFrame = () => this.mapFrame();
    // The trails of earlier visits are there from the first frame after they are read, even where a
    // visit starts in the walk and frames were drawn meanwhile.
    this.ready = (trails?.restore() ?? Promise.resolve()).then(() => this.cut());
  }

  /**
   * Follows the old ways of a host too; the ones before end. Where the player walks already, those
   * near are laid behind the walk and come in once they are there.
   */
  setOldWays(old: FollowedOldWays | null): void {
    this.old?.paths.dispose();
    this.old = old;
    this.oldHeld = false;
    if (!old) return;
    old.paths.hold = () => this.view.groundMissing ?? false;
    const laying = this.eye && this.lookedAt && old.paths.near(this.eye.clone().normalize());
    const shows = () => {
      if (this.old !== old) return;
      this.oldHeld = false;
      this.lookedAt = null;
    };
    if (!laying) return shows();
    this.oldHeld = true;
    void laying.then(shows);
  }

  /** Asks for the paths and the old ways round `at`; null where all of them are laid. */
  private layNear(at: Vec3d): Promise<boolean> | null {
    const asked = [this.paths?.near(at), this.old?.paths.near(at)].filter((p) => !!p);
    if (asked.length === 0) return null;
    return Promise.all(asked).then((laid) => laid.every(Boolean));
  }

  /** How far off the nearest path or old way is that the view does not show (m). */
  private edge(at: Vec3d): number {
    const old = this.oldHeld ? Infinity : (this.old?.paths.edge(at) ?? Infinity);
    return Math.min(this.paths?.edge(at) ?? Infinity, old);
  }

  /** Whether the cover is on: the host holds the character where it stands. */
  get covered(): boolean {
    return this.arrival?.covered ?? false;
  }

  /** Makes the view's next frame a cut: the player is about to be somewhere else. */
  cut(): void {
    this.eye = null;
  }

  /** Lays nothing until the view's or the map's next frame: they rest, and the GPU is another's. */
  rest(): void {
    if (this.trails) this.trails.pace = 0;
    if (this.old) this.old.paths.yields = true;
    if (!this.paths) return;
    this.paths.pace = 0;
    this.paths.yields = true;
  }

  /**
   * Lays the trail up `peak` for a player on the way there, before all others, and the footpaths it
   * reads before it; `cut` brings it into the view when the player goes. `wait` is called where it is
   * not laid yet. Null where the peak has no trail or it could not be laid.
   */
  async arrive(peak: number, wait?: () => void): Promise<LaidTrail | null> {
    const { trails, paths } = this;
    if (!trails) return null;
    if (trails.peek(peak) === undefined) wait?.();
    try {
      const missing = paths ? trails.waitsFor(peak) : [];
      if (missing.length > 0) {
        await paths!.lay(missing);
        this.trailsAgain();
      }
      return await trails.trail(peak);
    } catch {
      return null;
    }
  }

  /** Whether the map has had its frames since it last said so; anywhere but on the map always. */
  private mapSpares(): boolean {
    if (this.mapAt < 0) return true;
    if (this.light < MAP_FRAMES.between) return false;
    this.light = 0;
    return true;
  }

  private mapFrame(): void {
    const now = this.now();
    this.light = this.mapAt >= 0 && now - this.mapAt <= MAP_FRAMES.light ? this.light + 1 : 0;
    this.mapAt = now;
    this.eye = null;
    this.endArrival();
    if (this.trails) this.trails.pace = 1;
    if (this.paths) {
      if (this.wasLaying && !this.paths.busy) this.trailsAgain();
      this.wasLaying = this.paths.busy;
      this.paths.yields = false;
      this.paths.pace = this.o.onMap ?? 1;
      if (this.now() - this.drawnAt >= REDRAW) {
        this.drawPaths();
        this.drawDashes();
      }
      this.tidy();
    }
    const at = this.map.selection;
    if (at && at !== this.picked) {
      this.ask(at);
      // Those round the place first, with every worker.
      void this.paths?.near(at)?.then((laid) => {
        if (!laid || this.over) return;
        this.trailsAgain();
        this.drawnAt = this.dashedAt = -Infinity;
      });
    }
    this.picked = at;
  }

  /** Gives the map the lines of the paths laid since it last got some. */
  private drawPaths(): void {
    const { paths, map } = this;
    if (!paths || (paths.done === this.onMapDone && this.drawnAt > -Infinity)) return;
    this.drawnAt = this.now();
    if (paths.done > this.onMapDone) map.addPaths?.(paths.laidSince(this.onMapDone));
    this.onMapDone = paths.done;
  }

  /** Takes the dashes of the paths whose lines the map has away. */
  private drawDashes(): void {
    const { paths, map } = this;
    if (!paths || this.undashed === this.onMapDone) return;
    if (paths.busy && this.now() - this.dashedAt < DASHES) return;
    this.dashedAt = this.now();
    this.undashed = this.onMapDone;
    map.setUnlaid?.(paths.unlaid());
  }

  private viewFrame(eye: Readonly<Vec3d>): void {
    const { paths, trails } = this;
    this.mapAt = -1;
    const cut = !this.eye || this.eye.distanceTo(eye) > JUMP;
    (this.eye ??= new Vec3d()).copy(eye);
    const laying = paths?.busy ?? false;
    // The last footpath is there: whatever trail waited for one is laid now.
    if (this.wasLaying && !laying) this.trailsAgain();
    this.wasLaying = laying;
    // From high up there is no one place whose paths would be next.
    const low = eye.length() - this.radius <= TRAIL_REACH;
    const at = eye.clone().normalize();
    if (cut) {
      this.endArrival();
      this.lookedAt = at;
      if (low) this.arriveAt(at);
      else this.show(null);
    }
    if (this.arrival) this.goOn(at);
    else if ((paths || this.old) && low && !cut) this.lookAhead(at);
    // Under the cover only what is waited for is laid: the rest would take the tiles' turn.
    const pace = this.covered ? 0 : this.o.behindWalk;
    if (paths) paths.pace = pace;
    if (trails) trails.pace = laying ? 0 : pace;
    if (!low) {
      this.lookedAt = null;
      return;
    }
    if (cut || !this.askedAt || this.askedAt.distanceTo(at) * this.radius > ASK_AGAIN) {
      this.ask(at);
      paths?.center(at);
      // Laid ahead of the player, and shown at the edge.
      if (!this.arrival) void this.old?.paths.near(at);
      // Paths that a trail near here waits for may be laid by now.
      if (paths && trails && trails.progress.blocked > 0 && paths.done > this.trailsAt)
        this.trailsAgain();
    }
  }

  /** The player is at a new place: the view takes its paths at once, or as soon as they are laid. */
  private arriveAt(at: Vec3d): void {
    const near = this.layNear(at);
    if (near) return this.wait(at, near, true, true);
    this.trailsAgain();
    this.show(this.paths || this.old ? at : null);
    this.tidy();
    if (this.grounded(at)) return;
    this.wait(at, null, true, true);
    this.arrival!.frames = 0;
  }

  /** Whether the cover has no ground to wait for: it is final, or no body stands on it. */
  private grounded(at: Vec3d): boolean {
    const { view } = this;
    return view.cameraMode !== 'chase' || (view.standsAt?.(at) ?? true);
  }

  private wait(at: Vec3d, near: Promise<boolean> | null, covered: boolean, cut = false): void {
    const arrival: Arrival = { at, ready: !near, covered, cut, since: this.now(), frames: -1 };
    this.arrival = arrival;
    if (this.paths) this.paths.yields = !covered;
    if (this.old) this.old.paths.yields = !covered;
    void near?.then(() => {
      arrival.ready = true;
      if (!this.over) this.trailsAgain();
    });
    if (!covered) return;
    this.view.hurry = true;
    this.o.cover?.(near || !cut ? 'Laying the paths…' : GROUND_LINE);
  }

  /** The view near the edge of what it shows: the next paths, under a brief cover for a walker. */
  private lookAhead(at: Vec3d): void {
    if (this.lookedAt && this.lookedAt.distanceTo(at) * this.radius < LOOK) return;
    this.lookedAt = at;
    if (this.now() < this.restUntil || this.edge(at) >= EDGE) return;
    this.wait(at, this.layNear(at), this.view.cameraMode === 'chase');
  }

  /** A frame of an arrival: the takeover once the paths are laid, then the cover off. */
  private goOn(at: Vec3d): void {
    const a = this.arrival!;
    if (a.frames >= 0) {
      if (++a.frames <= SETTLE) return;
      if (a.cut && a.covered && this.view.groundCompiling && !this.grounded(at)) {
        // No fine tile can be drawn before the kernel is there: the patience starts after it.
        // A compilation tells nothing of how far it is: the time it has taken says it goes on.
        a.compiling ??= { from: this.now(), shown: -1 };
        const s = Math.floor((this.now() - a.compiling.from) / 1000);
        if (s !== a.compiling.shown) {
          a.compiling.shown = s;
          const clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
          this.o.cover?.(s < 3 ? COMPILING_LINE : `${COMPILING_LINE} ${clock}`);
        }
        a.since = this.now();
        return;
      }
      if (a.compiling) {
        a.compiling = undefined;
        this.o.cover?.(GROUND_LINE);
      }
      const late = this.now() - a.since > GROUND_PATIENCE;
      if (a.cut && !this.grounded(at)) {
        if (!late) return;
        console.warn('The ground here is not final yet: the walk goes on');
      }
      this.endArrival();
      return;
    }
    const late = this.now() - a.since > PATIENCE;
    if (!a.ready && !late) return;
    if (!a.ready && !a.covered) {
      // Nobody stands under a cover for them: asked for again, round where the flight is now.
      this.endArrival();
      this.lookedAt = null;
      return;
    }
    if (!a.ready) {
      console.warn(
        `The paths here were not laid in ${PATIENCE / 1000} s: the walk goes on without`,
      );
      this.restUntil = this.now() + REST;
    }
    a.frames = 0;
    if (a.covered) this.paths?.seen.waits.push(this.now() - a.since);
    // The free camera has flown on.
    this.show(at);
    if (!a.covered) return;
    this.tidy();
    if (a.cut && !this.grounded(at)) this.o.cover?.(GROUND_LINE);
  }

  /** What the last path leaves to do on the main thread, at a moment when nothing moves. */
  private tidy(): void {
    this.paths?.seal();
    void this.paths?.store?.();
  }

  private endArrival(): void {
    if (this.arrival?.covered) {
      this.view.hurry = false;
      this.o.cover?.(null);
    }
    this.arrival = null;
  }

  private ask(at: Readonly<Vec3d>): void {
    this.askedAt = new Vec3d(at.x, at.y, at.z);
    this.trails?.near(at);
  }

  /** The trails that waited for footpaths are looked at again. */
  private trailsAgain(): void {
    const done = this.paths?.done ?? 0;
    if (done === this.trailsAt) return;
    this.trailsAt = done;
    this.trails?.roadsLaid();
  }

  /** Takes the trails laid since the last takeover into the view, and the paths round `at`. */
  private show(at: Vec3d | null): void {
    const t = performance.now();
    const add = (this.trails?.laid() ?? []).filter(
      (trail) => trailDrawn(trail) && !this.shown.has(trail),
    );
    const paths = at && this.paths ? this.paths.take(at, SHOWN) : null;
    const part = at && this.old ? this.old.paths.take(at, SHOWN) : null;
    const old = part ? this.old!.lines(part) : [];
    if (add.length === 0 && !paths && old.length === 0) return;
    this.view.addWalks(add, paths, old);
    for (const trail of add) this.shown.add(trail);
    this.lastCut.trails = add.length;
    this.lastCut.paths = paths?.count ?? 0;
    this.lastCut.ms = performance.now() - t;
    if (paths) this.paths!.seen.takeovers.push(this.lastCut.ms);
  }

  /** Ends the laying with its world; the next one's follower takes the frames over. */
  dispose(): void {
    this.over = true;
    this.endArrival();
    this.view.onFrame = null;
    this.map.onFrame = null;
    this.map.setTrails([]);
    this.map.setUnlaid?.([]);
    this.trails?.dispose();
    this.paths?.dispose();
    this.old?.paths.dispose();
  }
}
