/**
 * What the shell's walk asks of the world (WP-2.122): the world queries over the ground the view
 * draws and the obstacles its layers place (`WorldQuery`, the engine's WP-2.118 and WP-2.119), the
 * ground the character's body moves on, the world's events, and the wait before a body is put
 * down.
 *
 * - **The ground** is `query.bodyGround(inset)`: the drawn facets, the tunnels, and the water with
 *   its bed. `ground` is one object for the body's life; it reads the world shown now, and knows
 *   nothing between two worlds. Where no tile at all is in yet, the body stands on the global
 *   grid's height (`grid`), as the walker before it did, so that the camera has a place to look
 *   from; the queries themselves say unknown there.
 * - **Putting down.** A body set over ground whose finest tile is not in yet would stand on a
 *   coarser tile's height and be lifted or dropped when the tile comes, and could stand in a tree.
 *   So `put` holds it until the drawn ground and everything that stands round it are known
 *   (`ready`), for at most `PUT_WAIT` seconds, `GROUND_WAIT` where the ground itself is missing, and
 *   then places it again. While the view is covered nobody sees it wait, so it waits as long as the
 *   cover does, whose own limit is `TrailFollower`'s.
 * - **The tide.** The sea and the water its tide reaches stand at the level of the world's time, on
 *   every device, whether the view draws a moving surface or paints the sea.
 * - **Events** (D-696): the day's phases, the weather and the thunder the view's lightning reports,
 *   watched from the character. A set clock and a load are jumps: nothing they pass over fires.
 */
import { MAX_TILE_LEVEL } from '@nickelm/wanderglobe/core';
import type { OrbitParams, Vec3d, WorldCalendar, WorldTime } from '@nickelm/wanderglobe/core';
import type { BodyGround } from '@nickelm/wanderglobe/body';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { WorldEvents, WorldQuery } from '@nickelm/wanderglobe/query';
import type { FollowedBody, ObstacleField, WorldEventsOptions } from '@nickelm/wanderglobe/query';
import { drawnGround } from '@nickelm/wanderglobe/render';
import type { DrawnTiles } from '@nickelm/wanderglobe/render';
import type { OpenedWorld } from '@nickelm/wanderglobe/world';

/** The longest a body waits to be put down (s): a layer that never comes must not hold the walk. */
export const PUT_WAIT = 12;
/**
 * The longest it waits where the finest ground itself is not in (s): on a coarser tile it would be
 * lifted by meters when the finest comes.
 */
export const GROUND_WAIT = 60;
/** A body put at a height is put on the highest floor up to this far over it (m). */
const PUT_REACH = 0.5;
/** Where a body asked to stand clear looks for room: rings round the place, this far out (m). */
const CLEAR_RINGS = [8, 11, 14, 18, 22, 26, 5] as const;
/** Down, it is moved out of what comes to stand there only while within this of the place (m). */
const LATE_REACH = 3;
/** The room it wants about it (m), on ground no steeper than this (rise over run), and dry. */
const CLEAR = { radius: 1.2, height: 2.2, stand: 0.4, wade: 0.05 } as const;
/** The same for a body that is down: the tide comes in round it and does not move it. */
const STAYS = { ...CLEAR, wade: Infinity } as const;

/** The view's parts it reads (`WorldScene`). */
export interface WalkView {
  readonly terrain: DrawnTiles;
  readonly obstacles: ObstacleField;
}

/** The body it puts down (`Walker`). */
export interface PutBody {
  readonly spot: Readonly<Vec3d>;
  setPlace(dir: Readonly<Vec3d>, heading: number, feet?: number): void;
}

export class WalkGround {
  query: WorldQuery | null = null;
  events: WorldEvents | null = null;
  /** The ground a body moves on: the world's shown now. */
  readonly ground: BodyGround;
  private bodyGround: BodyGround | null = null;
  private grid: ((d: Readonly<Vec3d>) => number | null) | null = null;
  private pending: {
    dir: Vec3d;
    heading: number;
    feet: number;
    clear: boolean;
    since: number | null;
    /** Down already, and watched for what comes to stand there. */
    down?: boolean;
  } | null = null;
  private followed: FollowedBody | null = null;

  constructor(
    private readonly view: WalkView,
    /** The body keeps this far off a tunnel's walls (m). */
    private readonly inset: number,
  ) {
    this.ground = {
      height: (d) => this.bodyGround?.height(d) ?? this.onGrid(d),
      layers: (d, feet, reach) => {
        const at = this.bodyGround?.layers?.(d, feet, reach);
        if (at) return at;
        const floor = this.onGrid(d);
        return floor === null ? null : { floor, ceiling: Infinity };
      },
      above: (d, feet) => {
        const at = this.bodyGround?.above?.(d, feet);
        if (at !== null && at !== undefined) return at;
        const floor = this.onGrid(d);
        return floor !== null && floor > feet ? floor : null;
      },
      waterLevel: (d) => {
        const at = this.bodyGround?.waterLevel?.(d);
        if (at !== null && at !== undefined) return at;
        const floor = this.onGrid(d);
        if (floor === null) return null;
        const sea = this.query?.seaLevel(d) ?? 0;
        return floor < Math.min(0, sea) ? sea : null;
      },
    };
  }

  /** The global grid's height where the drawn ground is unknown, else null. */
  private onGrid(d: Readonly<Vec3d>): number | null {
    return this.grid && this.query && !this.query.ground(d) ? this.grid(d) : null;
  }

  /**
   * The sea's level (m) where its water, or a river's that runs into it, stands over `d`, for a
   * figure and a camera that keep over it (`Walker.seaAt`); −Infinity elsewhere.
   */
  seaAt(d: Readonly<Vec3d>): number {
    const level = this.ground.waterLevel?.(d) ?? null;
    return level === null ? -Infinity : Math.min(level, this.query?.seaLevel(d) ?? 0);
  }

  /** The water's level or the bared bed (m) at `d`, null on other ground (`WorldScene.tideSurface`). */
  tideSurface(d: Readonly<Vec3d>): number | null {
    const w = this.query?.water(d);
    return w && (w.kind !== null || w.bed < 0) ? w.surface : null;
  }

  /** A world is shown: its queries and events from now on. */
  open(
    world: Pick<OpenedWorld, 'params' | 'edits' | 'riverIndex' | 'alignments' | 'paths' | 'global'>,
    time: {
      orbit: OrbitParams;
      calendar: WorldCalendar;
      weather: WorldEventsOptions['weather'];
      /** The world's clock, which the tide follows; with null the sea keeps its mean level. */
      now: (() => WorldTime) | null;
    },
    /** The height over the sea by the global grid (m), for where no tile is in yet. */
    grid: ((d: Readonly<Vec3d>) => number | null) | null = null,
  ): void {
    this.grid = grid;
    const { radius } = world.params;
    const { orbit, calendar, weather, now } = time;
    this.query = new WorldQuery({
      radius,
      ground: drawnGround(this.view.terrain),
      layers: world.edits.layers,
      rivers: world.riverIndex,
      // The paths laid later too, as the view takes them (WP-2.174b).
      roads: world.paths ? () => world.paths!.inView : world.alignments,
      geology: world.global.geology,
      obstacles: this.view.obstacles,
      tide: now ? { now, orbit, calendar } : null,
    });
    this.bodyGround = this.query.bodyGround(this.inset);
    this.events = new WorldEvents({ radius, orbit, calendar, weather });
  }

  /** The world goes: nothing is known until the next. */
  close(): void {
    this.query = this.events = this.bodyGround = this.pending = this.grid = null;
  }

  /** Keeps the obstacles round this body, and no longer round the one before. */
  follow(body: FollowedBody): void {
    if (this.followed) this.view.obstacles.unfollow(this.followed);
    this.view.obstacles.follow(body);
    this.followed = body;
  }

  /** Whether the drawn ground and what stands on it are known at `d`; asks for what is missing. */
  ready(d: Readonly<Vec3d>): boolean {
    if (this.known(d)) return this.view.obstacles.ready(d);
    this.query?.request(d);
    return false;
  }

  /** Whether the finest ground is in at `d`; asks for it. Whoever stands there is moved out of what comes later. */
  laid(d: Readonly<Vec3d>): boolean {
    if (this.known(d)) return true;
    this.query?.request(d);
    return false;
  }

  /** Whether the finest ground is in at `d`. */
  private known(d: Readonly<Vec3d>): boolean {
    const g = this.query?.ground(d);
    return !!g && g.level >= MAX_TILE_LEVEL;
  }

  /**
   * Puts `body` over `dir`: at once where the ground is ready, else as `waiting` finds it ready.
   * `clear` puts it at the nearest place with room about it: a hamlet's middle may be its well
   * (WP-2.125a). What stands there comes piece by piece (the village once it is planned, then its
   * trees), so such a body is watched until it leaves the place, and moved when something comes to
   * stand in it.
   */
  put(body: PutBody, dir: Readonly<Vec3d>, heading: number, feet = Infinity, clear = false): void {
    this.pending = { dir: dir.clone(), heading, feet, clear, since: null };
    this.set(body);
    if (this.ready(dir)) this.settled();
  }

  /** The body is down: done with, or watched where it asked to stand clear. */
  private settled(): void {
    if (this.pending!.clear) this.pending!.down = true;
    else this.pending = null;
  }

  /**
   * Whether the body put last still waits at `now` (s): the host steps it only when it does not.
   * `covered`: the view is covered while the ground here is laid.
   */
  waiting(body: PutBody, now: number, covered = false): boolean {
    const p = this.pending;
    if (!p) return false;
    p.since ??= now;
    if (p.down) {
      const { query } = this;
      if (!query) return false;
      if (body.spot.distanceTo(p.dir) * query.radius > LATE_REACH) this.pending = null;
      else if (
        query.walkable(p.dir, STAYS)?.ok === false &&
        this.clearPlace(p.dir, p.heading) !== p.dir
      )
        this.set(body);
      return false;
    }
    const ready = this.ready(p.dir);
    const most = this.known(p.dir) ? PUT_WAIT : GROUND_WAIT;
    if (!ready && (covered || now - p.since < most)) return true;
    if (!ready) console.warn(`The ground was not ready after ${most} s: put down as it is.`);
    this.set(body);
    this.settled();
    return false;
  }

  /** On the highest floor at `feet`; on the top ground where there is none (an older save's). */
  private set(body: PutBody): void {
    const p = this.pending!;
    const { heading, feet } = p;
    if (p.clear) p.dir = this.clearPlace(p.dir, heading);
    const { dir } = p;
    const known = feet === Infinity ? null : this.query?.floorAt(dir, feet + PUT_REACH);
    body.setPlace(dir, heading, known && known.floor > -Infinity ? feet + PUT_REACH : Infinity);
  }

  /**
   * `dir` where a body has room there by what is known, else the first place round it that has,
   * ahead first; `dir` too where none is known to have.
   */
  private clearPlace(dir: Vec3d, heading: number): Vec3d {
    const { query } = this;
    if (!query || query.walkable(dir, CLEAR)?.ok) return dir;
    for (const out of CLEAR_RINGS)
      for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
        const at = offsetPoint(dir, heading + (turn * Math.PI) / 4, out, 0, query.radius);
        if (query.walkable(at, CLEAR)?.ok) return at;
      }
    return dir;
  }
}
