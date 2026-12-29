/**
 * The obstacle records round the bodies a game names (WP-2.119, D-703): the solids of trees,
 * rocks and structures, kept for the blocks of ground the bodies stand in and near, and the
 * questions a body, a ray and a sight line ask of them.
 *
 * - **Blocks.** The ground is cut into level-12 tiles, about 190 m. `follow` names a body;
 *   `update`, once a frame, keeps the blocks within `reach` of each named body, builds what is new
 *   or has changed a source at a time within the frame's budget, and drops the blocks left behind.
 *   Only what is built is met: far from every named body a ray sees the ground alone.
 * - **Sources** (`ObstacleSource`) give a block's solids and say when they would give others: a
 *   layer's placed trees, a town's plan once its ground is in.
 * - **Lookup** is a hash of cells `CELL` m wide over points at sea level, a solid in each it
 *   touches.
 */
import * as exact from '../../core/exact';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import { tileForDirection } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import type {
  BodyContact,
  BodyObstacles,
  BodyShape,
  BodySlide,
  BodySupport,
} from '../body/obstacles';
import type { RayHit, RayObstacles } from '../query/worldQuery';
import { baseAt, gapTo, planOf, raySolid, reachOf, sweepDisc, topAt } from './solid';
import type { PlanHit, PlanPoint, Solid } from './solid';
import type { PutSolid } from './solids';

/** The level of the blocks the records are kept in: about 190 m, a chunk of the ground cover. */
export const BLOCK_LEVEL = 12;
/** The lookup's cells (m). */
const CELL = 16;

/** The field's tuning. */
export const FIELD = {
  /** Records are kept this far round each named body (m). */
  reach: 64,
  /** Sources built per frame, one block each. */
  perFrame: 1,
  /** A block's sources are asked again whether they changed every so many frames. */
  recheck: 16,
  /** Frames a block outlives its last body by. */
  linger: 120,
  /** A body keeps this far off what it slides along (m). */
  skin: 1e-3,
  /** Overlaps under this are contact, not burial (m). */
  touch: 5e-3,
  /** Something the body is deeper inside than this does not hold it: only the push acts (m). */
  buried: 0.1,
  /** The most a push moves a body in a step (m). */
  push: 0.25,
  /** Feet this far under a blocker's top still count as on it (m). */
  onTop: 0.02,
  /** The body's edge reaches this much short of its radius where a floor carries it (m). */
  edge: 0.02,
} as const;

/** Where a block's solids come from. */
export interface ObstacleSource {
  /**
   * What the block's solids depend on: they are built again when it changes (compared by
   * identity). Null while the source cannot say what stands there: the block is not ready.
   */
  version(block: TileKey): unknown;
  /**
   * Puts the block's solids, those whose middles lie in it; false if it could not after all, and
   * `more` where it has done a frame's work and goes on when asked again in the next: what it put
   * then does not count.
   */
  build(block: TileKey, put: PutSolid): boolean | 'more';
}

/** A body the records are kept round: `KinematicBody` is one. */
export interface FollowedBody {
  readonly spot: Readonly<Vec3d>;
}

interface Entry {
  solid: Solid;
  /** How far it reaches from its middle (m). */
  reach: number;
  mark: number;
}

/** The version of records that hold until they are built again (`renew`). */
const OLD = {};

interface Part {
  version: unknown;
  entries: Entry[];
}

interface Block {
  key: TileKey;
  parts: (Part | null)[];
  /** The frame each source is asked again after it could not build. */
  after: number[];
  lastUsed: number;
  checked: number;
}

interface Follow {
  /** Where its blocks were last worked out for, and which they were. */
  at: Vec3d | null;
  blocks: Block[];
}

const blockId = (k: TileKey): number =>
  (k.face * exact.pow(2, BLOCK_LEVEL) + k.y) * exact.pow(2, BLOCK_LEVEL) + k.x;

/** Whether directions lie in a block: the test sources pick its solids by. */
export function inBlock(k: TileKey): (d: Readonly<Vec3d>) => boolean {
  const n = 1 << k.level;
  const center = cubeFaceUvToDirection(k.face, (k.x + 0.5) / n, (k.y + 0.5) / n);
  let cos = 1;
  for (const i of [0, 1])
    for (const j of [0, 1])
      cos = Math.min(cos, cubeFaceUvToDirection(k.face, (k.x + i) / n, (k.y + j) / n).dot(center));
  cos -= 1e-9;
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  return (d) => {
    if (d.x * center.x + d.y * center.y + d.z * center.z < cos) return false;
    directionToCubeFace(d, uv);
    return uv.face === k.face && Math.floor(uv.u * n) === k.x && Math.floor(uv.v * n) === k.y;
  };
}

export class ObstacleField implements BodyObstacles, RayObstacles {
  readonly radius: number;
  /** Switched off, nothing is met. */
  enabled = true;
  /** Blocks and solids held, and the sources still to build round the named bodies. */
  readonly stats = { blocks: 0, solids: 0, pending: 0 };
  private readonly sources: readonly ObstacleSource[];
  private readonly reach: number;
  /** Sources built per frame; a host raises it while nothing is seen (`WorldScene.hurry`). */
  perFrame: number;
  private readonly blocks = new Map<number, Block>();
  private readonly cells = new Map<number, Entry[]>();
  private readonly follows = new Map<FollowedBody, Follow>();
  private frame = 0;
  private mark = 0;
  // Scratch, reused from call to call.
  private readonly found: Entry[] = [];
  private readonly plan: PlanPoint = { u: 0, v: 0 };
  private readonly hit: PlanHit = { t: 0, nu: 0, nv: 0 };
  private readonly off = new Vec3d();
  private readonly rest = new Vec3d();
  private readonly n = new Vec3d();
  private readonly contact: BodyContact = { what: '', normal: new Vec3d() };

  constructor(opts: {
    /** The planet's radius (m). */
    radius: number;
    sources: readonly ObstacleSource[];
    reach?: number;
    perFrame?: number;
  }) {
    this.radius = opts.radius;
    this.sources = opts.sources;
    this.reach = opts.reach ?? FIELD.reach;
    this.perFrame = opts.perFrame ?? FIELD.perFrame;
  }

  /** Keeps the records round `body` from the next `update` on, until `unfollow`. */
  follow(body: FollowedBody): void {
    if (!this.follows.has(body)) this.follows.set(body, { at: null, blocks: [] });
  }

  unfollow(body: FollowedBody): void {
    this.follows.delete(body);
  }

  /** Once a frame: builds and drops records for the named bodies, `perFrame` sources at most. */
  update(): void {
    this.work(this.perFrame);
  }

  /** Builds everything round the named bodies now, for a start or a test. */
  settle(): void {
    this.work(Infinity);
  }

  /** Whether any body is followed: without one there are no records. */
  get following(): boolean {
    return this.follows.size > 0;
  }

  /** Whether the records round `d` are all in. */
  ready(d: Readonly<Vec3d>): boolean {
    for (const k of this.keysRound(d)) {
      const b = this.blocks.get(blockId(k));
      if (!b || b.parts.some((p) => p === null || p.version === OLD)) return false;
    }
    return true;
  }

  /** Forgets every record: a new world. */
  clear(): void {
    this.blocks.clear();
    this.cells.clear();
    for (const f of this.follows.values()) {
      f.at = null;
      f.blocks = [];
    }
    this.stats.blocks = this.stats.solids = this.stats.pending = 0;
  }

  /**
   * The ground under the blocks `changed` names is another: their records are built again and stand
   * as they are until then, so a body on a stair keeps it. The rest stays.
   */
  renew(changed: (block: TileKey) => boolean): void {
    for (const b of this.blocks.values()) {
      if (!changed(b.key)) continue;
      for (const p of b.parts) if (p) p.version = OLD;
      b.checked = -Infinity;
    }
  }

  /** Calls `fn` for each solid that reaches within `reach` m of `d` in plan. */
  forEachNear(d: Readonly<Vec3d>, reach: number, fn: (s: Solid) => void): void {
    this.gather(d, reach);
    for (const e of this.found) fn(e.solid);
  }

  // ---- Upkeep ----

  private work(budget: number): void {
    this.frame++;
    for (const [body, f] of this.follows) {
      if (!f.at || f.at.distanceTo(body.spot) * this.radius > 4) {
        f.at = (f.at ?? new Vec3d()).copy(body.spot);
        f.blocks = [];
        for (const k of this.keysRound(body.spot)) {
          const id = blockId(k);
          let b = this.blocks.get(id);
          if (!b) {
            b = {
              key: k,
              parts: this.sources.map(() => null),
              after: this.sources.map(() => 0),
              lastUsed: 0,
              checked: -Infinity,
            };
            this.blocks.set(id, b);
          }
          if (!f.blocks.includes(b)) f.blocks.push(b);
        }
      }
      for (const b of f.blocks) b.lastUsed = this.frame;
    }
    let built = 0;
    let pending = 0;
    for (const f of this.follows.values())
      for (const b of f.blocks) {
        const whole = !b.parts.includes(null);
        if (b.checked === this.frame || (whole && this.frame - b.checked < FIELD.recheck)) continue;
        let all = true;
        for (let i = 0; i < this.sources.length; i++) {
          const src = this.sources[i]!;
          const v = src.version(b.key);
          const part = b.parts[i];
          if (part && part.version === v) continue;
          if (v !== null && built < budget && this.frame >= b.after[i]!) {
            built++;
            const done = this.build(b, i, v, budget === Infinity);
            if (done === true) continue;
            if (done === false) b.after[i] = this.frame + FIELD.recheck;
          }
          // What stood there stays until the new records are in.
          all = false;
          if (!part) pending++;
        }
        if (all) b.checked = this.frame;
      }
    if (this.frame % 30 === 0)
      for (const [id, b] of this.blocks)
        if (this.frame - b.lastUsed > FIELD.linger) {
          for (const p of b.parts) if (p) this.remove(p.entries);
          this.blocks.delete(id);
        }
    this.stats.blocks = this.blocks.size;
    this.stats.pending = pending;
  }

  /** The blocks within reach of `d`. */
  private keysRound(d: Readonly<Vec3d>): TileKey[] {
    const out = new Map<number, TileKey>();
    const e = new Vec3d(0, 1, 0).cross(d);
    if (e.length() < 1e-9) e.set(1, 0, 0);
    e.normalize();
    const n = new Vec3d().copy(d).cross(e);
    // Steps shorter than a block, so none within reach is passed over.
    const m = Math.max(1, Math.ceil(this.reach / 100));
    const a = this.reach / m / this.radius;
    const p = new Vec3d();
    for (let i = -m; i <= m; i++)
      for (let j = -m; j <= m; j++) {
        const k = tileForDirection(
          p
            .copy(d)
            .addScaled(e, i * a)
            .addScaled(n, j * a)
            .normalize(),
          BLOCK_LEVEL,
        );
        out.set(blockId(k), k);
      }
    return [...out.values()];
  }

  private build(b: Block, i: number, version: unknown, whole: boolean): boolean | 'more' {
    const entries: Entry[] = [];
    let done: boolean | 'more';
    do {
      entries.length = 0;
      done = this.sources[i]!.build(b.key, (solid) =>
        entries.push({ solid, reach: reachOf(solid), mark: 0 }),
      );
    } while (done === 'more' && whole);
    if (done !== true) return done;
    const old = b.parts[i];
    if (old) this.remove(old.entries);
    b.parts[i] = { version, entries };
    for (const e of entries)
      this.forCells(e, (key) => {
        const c = this.cells.get(key);
        if (c) c.push(e);
        else this.cells.set(key, [e]);
      });
    this.stats.solids += entries.length;
    return true;
  }

  private remove(entries: readonly Entry[]): void {
    for (const e of entries)
      this.forCells(e, (key) => {
        const c = this.cells.get(key);
        const at = c ? c.indexOf(e) : -1;
        if (at < 0) return;
        if (c!.length === 1) this.cells.delete(key);
        else {
          c![at] = c![c!.length - 1]!;
          c!.pop();
        }
      });
    this.stats.solids -= entries.length;
  }

  private forCells(e: Entry, fn: (key: number) => void): void {
    const R = this.radius;
    const { x, y, z } = e.solid.at;
    const r = e.reach;
    const lo = (v: number) => Math.floor((v * R - r) / CELL);
    const hi = (v: number) => Math.floor((v * R + r) / CELL);
    for (let i = lo(x); i <= hi(x); i++)
      for (let j = lo(y); j <= hi(y); j++)
        for (let k = lo(z); k <= hi(z); k++) fn(cellKey(i, j, k));
  }

  /** The solids that reach within `reach` m of `d` in plan, each once, into `found`. */
  private gather(d: Readonly<Vec3d>, reach: number): void {
    const R = this.radius;
    const found = this.found;
    found.length = 0;
    if (!this.enabled || this.cells.size === 0) return;
    const mark = ++this.mark;
    const x = d.x * R;
    const y = d.y * R;
    const z = d.z * R;
    const i1 = Math.floor((x + reach) / CELL);
    const j1 = Math.floor((y + reach) / CELL);
    const k1 = Math.floor((z + reach) / CELL);
    for (let i = Math.floor((x - reach) / CELL); i <= i1; i++)
      for (let j = Math.floor((y - reach) / CELL); j <= j1; j++)
        for (let k = Math.floor((z - reach) / CELL); k <= k1; k++) {
          const c = this.cells.get(cellKey(i, j, k));
          if (!c) continue;
          for (const e of c) {
            if (e.mark === mark) continue;
            e.mark = mark;
            const a = e.solid.at;
            const r = e.reach + reach;
            const dx = (a.x - d.x) * R;
            const dy = (a.y - d.y) * R;
            const dz = (a.z - d.z) * R;
            if (dx * dx + dy * dy + dz * dz <= r * r) found.push(e);
          }
        }
  }

  // ---- What a body asks ----

  /** Whether a solid stops a body whose feet are at `feet`, met `u` m along it. */
  private stops(s: Solid, u: number, feet: number, shape: Readonly<BodyShape>): boolean {
    if (s.cls === 'floor') return false;
    if (baseAt(s, u) >= feet + shape.height) return false;
    const top = topAt(s, u);
    return top > feet + (s.cls === 'step' ? shape.step + 1e-6 : FIELD.onTop);
  }

  slide(
    d: Readonly<Vec3d>,
    move: Readonly<Vec3d>,
    feet: number,
    shape: Readonly<BodyShape>,
    out: BodySlide,
  ): BodySlide {
    const R = this.radius;
    const r = shape.radius;
    const { plan, hit, off, rest, n } = this;
    off.set(0, 0, 0);
    rest.copy(move);
    out.contact = null;
    this.gather(d, move.length() + r + 0.1);
    const found = this.found;
    // What the body is well inside holds nothing: the push takes it out.
    let k = 0;
    for (const e of found) {
      planOf(e.solid, d, R, plan);
      if (gapTo(e.solid, plan.u, plan.v, hit) > r - FIELD.buried) found[k++] = e;
    }
    found.length = k;
    for (let i = 0; i < 4 && k > 0; i++) {
      const long = rest.length();
      if (long < 1e-9) break;
      let best = Infinity;
      let nu = 0;
      let nv = 0;
      let at: Solid | null = null;
      for (const e of found) {
        const s = e.solid;
        planOf(s, d, R, plan);
        const u = plan.u + off.dot(s.ax);
        const v = plan.v + off.dot(s.side);
        const du = rest.dot(s.ax);
        const dv = rest.dot(s.side);
        if (!sweepDisc(s, u, v, du, dv, r, hit) || hit.t >= best) continue;
        if (!this.stops(s, u + du * hit.t, feet, shape)) continue;
        best = hit.t;
        nu = hit.nu;
        nv = hit.nv;
        at = s;
      }
      if (!at) {
        off.add(rest);
        break;
      }
      const free = Math.max(0, best - FIELD.skin / long);
      off.addScaled(rest, free);
      rest.scale(1 - free);
      n.set(0, 0, 0).addScaled(at.ax, nu).addScaled(at.side, nv);
      // Along the side: the part of the move into it goes. Two sides that both turn it back hold it.
      const last = out.contact?.normal;
      rest.addScaled(n, -rest.dot(n));
      const held = last !== undefined && rest.dot(last) < -1e-9;
      this.contact.what = at.what;
      this.contact.normal.copy(n);
      out.contact = this.contact;
      if (held) break;
    }
    if (k === 0) off.copy(move);
    out.move.copy(off);
    return out;
  }

  push(d: Readonly<Vec3d>, feet: number, shape: Readonly<BodyShape>, out: Vec3d): number {
    const R = this.radius;
    const { plan, hit } = this;
    out.set(0, 0, 0);
    this.gather(d, shape.radius);
    let far = 0;
    for (const e of this.found) {
      const s = e.solid;
      planOf(s, d, R, plan);
      const u = plan.u + out.dot(s.ax);
      const v = plan.v + out.dot(s.side);
      const deep = shape.radius - gapTo(s, u, v, hit);
      if (deep <= FIELD.touch || !this.stops(s, u, feet, shape)) continue;
      out.addScaled(s.ax, hit.nu * deep).addScaled(s.side, hit.nv * deep);
      far = out.length();
    }
    if (far > FIELD.push) out.scale(FIELD.push / far);
    return Math.min(far, FIELD.push);
  }

  support(
    d: Readonly<Vec3d>,
    feet: number,
    shape: Readonly<BodyShape>,
    out: BodySupport,
  ): BodySupport {
    const R = this.radius;
    const { plan, hit } = this;
    out.floor = -Infinity;
    out.slope = 0;
    out.ceiling = Infinity;
    const r = Math.max(0, shape.radius - FIELD.edge);
    this.gather(d, r);
    for (const e of this.found) {
      const s = e.solid;
      planOf(s, d, R, plan);
      if (gapTo(s, plan.u, plan.v, hit) > r) continue;
      const top = topAt(s, plan.u);
      if (top <= feet + (s.cls === 'block' ? FIELD.onTop : shape.step)) {
        if (top > out.floor) {
          out.floor = top;
          out.slope = Math.abs(s.grade);
        }
      } else if (s.cls !== 'floor') {
        const base = baseAt(s, plan.u);
        if (base > feet) out.ceiling = Math.min(out.ceiling, base);
      }
    }
    return out;
  }

  // ---- What a ray asks ----

  raycast(origin: Readonly<Vec3d>, dir: Readonly<Vec3d>, reach: number): RayHit | null {
    if (!this.enabled || this.cells.size === 0) return null;
    const R = this.radius;
    const step = CELL / 2;
    const p = new Vec3d();
    const seen = new Set<Solid>();
    let best: RayHit | null = null;
    for (let s = step / 2; s - step / 2 <= reach; s += step) {
      // Everything met before this piece of the ray is nearer than anything on it.
      if (best && best.distance < s - step / 2) break;
      p.copy(origin).addScaled(dir, s).normalize();
      this.gather(p, step / 2 + 0.1);
      for (const e of this.found) {
        const solid = e.solid;
        if (solid.open || seen.has(solid)) continue;
        seen.add(solid);
        const h = raySolid(solid, origin, dir, reach, R);
        if (h && (!best || h.distance < best.distance))
          best = {
            distance: h.distance,
            point: new Vec3d().copy(origin).addScaled(dir, h.distance),
            normal: h.normal,
            what: solid.what,
          };
      }
    }
    return best;
  }
}

/** A cell's key; cells 2,000 km apart may share one, which the distance tells apart. */
function cellKey(i: number, j: number, k: number): number {
  return ((i & 0x1ffff) * 0x20000 + (j & 0x1ffff)) * 0x20000 + (k & 0x1ffff);
}
