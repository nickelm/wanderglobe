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
 *   (`ready`), for at most `PUT_WAIT` seconds, and then places it again.
 * - **Events** (D-696): the day's phases, the weather and the thunder the view's lightning reports,
 *   watched from the character. A set clock and a load are jumps: nothing they pass over fires.
 */
import { MAX_TILE_LEVEL } from '@nickelm/wanderglobe/core';
import type { OrbitParams, Vec3d, WorldCalendar } from '@nickelm/wanderglobe/core';
import type { BodyGround } from '@nickelm/wanderglobe/body';
import { WorldEvents, WorldQuery } from '@nickelm/wanderglobe/query';
import type { FollowedBody, ObstacleField, WorldEventsOptions } from '@nickelm/wanderglobe/query';
import { drawnGround } from '@nickelm/wanderglobe/render';
import type { DrawnTiles } from '@nickelm/wanderglobe/render';
import type { OpenedWorld } from '@nickelm/wanderglobe/world';

/** The longest a body waits to be put down (s): a layer that never comes must not hold the walk. */
export const PUT_WAIT = 12;
/** A body put at a height is put on the highest floor up to this far over it (m). */
const PUT_REACH = 0.5;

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
  private pending: { dir: Vec3d; heading: number; feet: number; since: number | null } | null =
    null;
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
        return floor !== null && floor < 0 ? 0 : null;
      },
    };
  }

  /** The global grid's height where the drawn ground is unknown, else null. */
  private onGrid(d: Readonly<Vec3d>): number | null {
    return this.grid && this.query && !this.query.ground(d) ? this.grid(d) : null;
  }

  /** A world is shown: its queries and events from now on. */
  open(
    world: Pick<OpenedWorld, 'params' | 'edits' | 'riverIndex' | 'alignments' | 'global'>,
    time: { orbit: OrbitParams; calendar: WorldCalendar; weather: WorldEventsOptions['weather'] },
    /** The height over the sea by the global grid (m), for where no tile is in yet. */
    grid: ((d: Readonly<Vec3d>) => number | null) | null = null,
  ): void {
    this.grid = grid;
    const { radius } = world.params;
    this.query = new WorldQuery({
      radius,
      ground: drawnGround(this.view.terrain),
      layers: world.edits.layers,
      rivers: world.riverIndex,
      roads: world.alignments,
      geology: world.global.geology,
      obstacles: this.view.obstacles,
    });
    this.bodyGround = this.query.bodyGround(this.inset);
    const { orbit, calendar, weather } = time;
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
    const g = this.query?.ground(d);
    if (g && g.level >= MAX_TILE_LEVEL) return this.view.obstacles.ready(d);
    this.query?.request(d);
    return false;
  }

  /** Puts `body` over `dir`: at once where the ground is ready, else as `waiting` finds it ready. */
  put(body: PutBody, dir: Readonly<Vec3d>, heading: number, feet = Infinity): void {
    this.pending = { dir: dir.clone(), heading, feet, since: null };
    this.set(body);
    if (this.ready(dir)) this.pending = null;
  }

  /** Whether the body put last still waits at `now` (s): the host steps it only when it does not. */
  waiting(body: PutBody, now: number): boolean {
    const p = this.pending;
    if (!p) return false;
    p.since ??= now;
    const ready = this.ready(p.dir);
    if (!ready && now - p.since < PUT_WAIT) return true;
    if (!ready) console.warn(`The ground was not ready after ${PUT_WAIT} s: put down as it is.`);
    this.set(body);
    this.pending = null;
    return false;
  }

  /** On the highest floor at `feet`; on the top ground where there is none (an older save's). */
  private set(body: PutBody): void {
    const { dir, heading, feet } = this.pending!;
    const known = feet === Infinity ? null : this.query?.floorAt(dir, feet + PUT_REACH);
    body.setPlace(dir, heading, known && known.floor > -Infinity ? feet + PUT_REACH : Infinity);
  }
}
