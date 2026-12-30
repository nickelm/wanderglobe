/**
 * The open field's furlongs near the camera (WP-2.64a): the world's furlong records
 * (world/farmland/furlongs.ts) of the field cells within `FURLONG_TABLE.range` of the eye, in a
 * hash table on the GPU, and the one ridge-and-furrow formula on both sides of it.
 *
 * - **The table.** A tail of the town ground's storage buffer (`GroundTail`: the terrain's
 *   fragment stage has neither a sampled texture nor a storage buffer to spare) of `SLOTS` records of `TEXELS` texels each, keyed by the field
 *   cell (open addressing from `cellHash`, at most `PROBES` probes). Rebuilt on the CPU when the
 *   eye has moved `rebuild` m, or while records wait for their ground; records are cached per
 *   cell, so a rebuild computes only the cells new to the range.
 * - **The GPU** (`node`): the field's Voronoi cell, its neighbor and the distance to their
 *   boundary from the sea-level point (as `fieldAt`); the furlong's local frame from the wrapped
 *   ground position (`wrapped`, the planet position modulo WAVE_PERIOD, a multiple of the
 *   lattice), so the ridges' phase is exact to a millimeter where a float32 planet position is
 *   off by centimeters; the lift (`furlongHeight`) and its gradient for the normal.
 * - **The CPU twin** (`liftAt`): `furlongLiftAt` over the records in the table, so the walker
 *   stands on the surface the vertex stage lifts (tests/gpu/furlongs.test.ts compares them).
 */
import type { Node } from 'three/webgpu';
import {
  If,
  abs,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  int,
  ivec3,
  length,
  max,
  round,
  select,
  sin,
  smoothstep,
  sqrt,
  uint,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import type { WorldSeed } from '../../../core/rng';
import { FIELD_CELL, SEED_FIELD, canopySeed, cellHash, voronoi } from '../../../world/canopy';
import {
  FURLONG,
  FarmlandWorld,
  cellKey,
  furlongLiftAt,
  furlongRecord,
  tangentFrame,
} from '../../../world/farmland';
import type { FarmlandContext, FieldMaps, FurlongRecord } from '../../../world/farmland';
import type { WorldGraph } from '../../../world/graph/graph';
import type { RiverSegments } from '../../../world/riverIndex';
import { habitabilityAt } from '../../common/habitabilityTexture';
import type { GroundTail } from '../city/cityGround';
import type { InfraScene } from '../infra/infraScene';
import { cellHashNode, hashBitsNode } from '../../common/canopyNode';
import { WAVE_PERIOD } from '../water/waterShading';

type F = Node<'float'>;
type I = Node<'int'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type I3 = Node<'ivec3'>;

/** The table's size and reach: tuning values. */
export const FURLONG_TABLE = {
  /** Field cells whose site lies within this of the eye's ground point (m) are in the table. */
  range: 2400,
  /** The eye moves this far (m) before the table is rebuilt. */
  rebuild: 200,
  /** Sampling step (m) of the disk round the eye when listing its cells. */
  step: 64,
  /** CPU time (ms) a rebuild may spend computing new records per frame. */
  budgetMs: 4,
} as const;

const SLOTS = 1024;
const TEXELS = 12;
const PROBES = 8;
const TABLE_SEED = 0x6b2f1d;

/** The slot a cell's probe sequence starts at (the GPU's `slotNode`). */
function slotOf(c: readonly number[]): number {
  return cellHash(c[0]!, c[1]!, c[2]!, TABLE_SEED) & (SLOTS - 1);
}

const wrap = (x: number) => ((x % WAVE_PERIOD) + WAVE_PERIOD) % WAVE_PERIOD;

export class FurlongTable {
  /** Bumped when the table's records change (the CPU twin's caches key on it). */
  version = 0;
  private readonly data: Float32Array;
  private readonly cache = new Map<string, FurlongRecord | null>();
  private readonly inTable = new Map<string, FurlongRecord>();
  private center: Vec3d | null = null;
  private wanted: { cell: [number, number, number]; dist: number }[] = [];
  private incomplete = false;
  private retryAt = 0;

  constructor(
    readonly farmland: FarmlandContext,
    private readonly host: GroundTail,
    /** 1 draws the furlongs, 0 not (`OFF=furlongs`). */
    readonly enabled = uniform(1),
  ) {
    this.data = host.floats;
  }

  /** The record of a field cell if the table holds it (what the GPU sees). */
  readonly recordOf = (c: readonly [number, number, number]): FurlongRecord | null =>
    this.inTable.get(cellKey(c)) ?? null;

  /** The furlongs' lift (m, true scale) under a unit direction: the CPU twin of `node`. */
  liftAt(d: Readonly<Vec3d>): number {
    if (this.enabled.value < 0.5 || this.inTable.size === 0) return 0;
    return furlongLiftAt(d, this.farmland.radius, this.farmland.fieldSeed, this.recordOf);
  }

  /** How many records the table holds, and how many cells it lists. */
  get stats(): { records: number; cells: number } {
    return { records: this.inTable.size, cells: this.wanted.length };
  }

  /**
   * Keeps the table round the eye's ground point (`eye`, planet-centered m or a direction): lists the cells in
   * range when the eye has moved, computes their records within the frame's budget, and writes
   * the table when it changed. `now` in ms.
   */
  update(eye: Readonly<Vec3d>, now = performance.now()): void {
    const R = this.farmland.radius;
    const up = new Vec3d(eye.x, eye.y, eye.z).normalize();
    const moved = !this.center || this.center.distanceTo(up) * R > FURLONG_TABLE.rebuild;
    if (moved) {
      this.center = up;
      this.list();
      this.incomplete = true;
    } else if (!this.incomplete && now < this.retryAt) return;
    if (!this.incomplete && now >= this.retryAt) this.incomplete = true;
    if (!this.incomplete) return;
    const start = performance.now();
    let pending = false;
    let spent = false;
    for (const w of this.wanted) {
      const k = cellKey(w.cell);
      if (this.cache.has(k)) continue;
      if (performance.now() - start > FURLONG_TABLE.budgetMs) {
        spent = true;
        break;
      }
      const r = furlongRecord(w.cell, this.farmland);
      if (r === 'pending') pending = true;
      else this.cache.set(k, r);
    }
    if (this.cache.size > 50_000) this.cache.clear();
    this.write();
    this.incomplete = spent;
    // Records waiting for their ground are tried again in a second.
    this.retryAt = pending ? now + 1000 : Infinity;
  }

  /** Works every record out again: the lines the furlongs keep off changed. */
  refresh(): void {
    this.cache.clear();
    this.center = null;
  }

  /** Lists the field cells in range of the center, nearest first. */
  private list(): void {
    const R = this.farmland.radius;
    const c = this.center!;
    const { east, north } = tangentFrame(c);
    const seed = this.farmland.fieldSeed ^ SEED_FIELD;
    const seen = new Map<string, { cell: [number, number, number]; dist: number }>();
    const p = new Vec3d();
    const range = FURLONG_TABLE.range;
    const step = FURLONG_TABLE.step;
    for (let e = -range; e <= range; e += step)
      for (let n = -range; n <= range; n += step) {
        const dist = Math.hypot(e, n);
        if (dist > range) continue;
        p.copy(c)
          .addScaled(east, e / R)
          .addScaled(north, n / R)
          .normalize();
        const v = voronoi(p.x * R, p.y * R, p.z * R, FIELD_CELL, seed);
        const k = cellKey(v.cell);
        const had = seen.get(k);
        if (!had) seen.set(k, { cell: v.cell, dist });
        else if (dist < had.dist) had.dist = dist;
      }
    this.wanted = [...seen.values()].sort((a, b) => a.dist - b.dist);
  }

  /** Writes the records of the listed cells into the table, nearest first. */
  private write(): void {
    const d = this.data;
    d.fill(0);
    const before = this.inTable.size;
    const keys = [...this.inTable.keys()];
    this.inTable.clear();
    let changed = false;
    for (const w of this.wanted) {
      const k = cellKey(w.cell);
      const rec = this.cache.get(k);
      if (!rec) continue;
      // The first free slot of the cell's probe sequence; none, and the record waits.
      let slot = -1;
      const s0 = slotOf(w.cell);
      for (let i = 0; i < PROBES; i++) {
        const s = (s0 + i) & (SLOTS - 1);
        if (d[s * TEXELS * 4 + 3] === 0) {
          slot = s;
          break;
        }
      }
      if (slot < 0) continue;
      pack(rec, d, slot * TEXELS * 4);
      this.inTable.set(k, rec);
    }
    if (this.inTable.size !== before || keys.some((k) => !this.inTable.has(k))) changed = true;
    if (changed) {
      this.version++;
      this.host.touch();
    }
  }

  /**
   * The furlong at a ground point (inlined: call inside a `Fn`): the lift (m) from the sea-level
   * point `fieldPoint` (its Voronoi cell), the wrapped ground position `wrapped` and the unit up;
   * with `withGradient`, also its gradient (vec3, m per m, tangent) and the strip's hash (0..1),
   * for the fragment stage. Zero where the table holds no record or it is off.
   */
  node(
    fieldPoint: V3,
    wrapped: V3,
    up: V3,
    seed: U,
    withGradient: boolean,
  ): { height: F; gradient: V3; strip: F; on: F } {
    const height = float(0).toVar();
    const gradient = vec3(0).toVar();
    const strip = float(0.5).toVar();
    const on = float(0).toVar();
    const v = voronoiNode(fieldPoint, seed.bitXor(uint(SEED_FIELD)) as U);
    const slot = this.lookup(v.cell);
    If(slot.greaterThanEqual(0).and(this.enabled.greaterThan(0.5)), () => {
      const at = (k: number) => this.load(slot, k);
      const t1 = at(1);
      const t2 = at(2);
      const t3 = at(3);
      const t4 = at(4);
      const t5 = at(5);
      const t6 = at(6);
      const e1 = t2.xyz;
      const e2 = t3.xyz;
      // The offset from the site, exact: wrapped coordinates differ by whole periods.
      const dw = wrapped.sub(t1.xyz).toVar();
      dw.assign(dw.sub(round(dw.div(WAVE_PERIOD)).mul(WAVE_PERIOD)));
      const dt = dw.sub(up.mul(dot(dw, up)));
      const x = dot(dt, e1).toVar();
      const y = dot(dt, e2).toVar();
      // The neighbor across the boundary, in the local frame.
      const nl = vec2(dot(v.delta, e1), dot(v.delta, e2));
      const nn = nl.div(max(length(nl), 1e-6)).toVar();
      const P = vec2(x, y);
      // The lines (at most two of four points each).
      const lines = [
        { count: t6.x, clearance: t6.y, a: at(7), b: at(8) },
        { count: t6.z, clearance: t6.w, a: at(9), b: at(10) },
      ];
      const odd = float(0).toVar();
      const keep = float(1).toVar();
      const q = [float(1e9).toVar(), float(1e9).toVar()];
      const dirs = [vec2(1, 0).toVar(), vec2(1, 0).toVar()];
      lines.forEach((l, i) => {
        If(l.count.greaterThan(0.5), () => {
          const pts = [l.a.xy, l.a.zw, l.b.xy, l.b.zw];
          const best = float(1e9).toVar();
          const sign = float(1).toVar();
          for (let k = 0; k < 3; k++) {
            const a0 = pts[k]!;
            const vv = pts[k + 1]!.sub(a0);
            const l2 = max(dot(vv, vv), 1e-9);
            const t = clamp(dot(P.sub(a0), vv).div(l2), 0, 1);
            const dd = length(P.sub(a0).sub(vv.mul(t)));
            If(dd.lessThan(best), () => {
              best.assign(dd);
              sign.assign(
                select(
                  vv.x
                    .mul(y.sub(a0.y))
                    .sub(vv.y.mul(x.sub(a0.x)))
                    .greaterThanEqual(0),
                  float(1),
                  float(-1),
                ),
              );
              dirs[i]!.assign(vv.div(sqrt(l2)));
            });
          }
          q[i]!.assign(best.mul(sign));
          If(sign.lessThan(0), () => {
            odd.assign(float(1).sub(odd));
          });
          keep.assign(keep.mul(smoothstep(l.clearance, l.clearance.add(FURLONG.lineFade), best)));
        });
      });
      const sideB = odd.greaterThan(0.5);
      const angle = select(sideB, t4.z, float(0));
      const spacing = select(sideB, t4.w, t1.w);
      const phase = select(sideB, t5.x, t3.w);
      const ax = cos(angle).toVar();
      const ay = sin(angle).toVar();
      const u = x.negate().mul(ay).add(y.mul(ax)).toVar();
      const vAcross = x.mul(ax).add(y.mul(ay));
      const tt = u.div(FURLONG.swingLength).toVar();
      const bell = exp(float(0.5).mul(float(1).sub(tt.mul(tt)))).toVar();
      const swing = t4.x;
      const s = vAcross.sub(swing.mul(tt).mul(bell)).add(phase).toVar();
      const k = float(2 * Math.PI)
        .div(spacing)
        .toVar();
      const ridgeAmp = t2.w.mul(0.5);
      const ridge = ridgeAmp.mul(cos(s.mul(k)));
      const town = select(
        t5.w.greaterThan(0),
        smoothstep(t5.w, t5.w.add(20), length(P.sub(vec2(t5.y, t5.z)))),
        float(1),
      ).toVar();
      const head = smoothstep(FURLONG.headland[0], FURLONG.headland[1], v.edge).toVar();
      // How far a direction (cx, cy) runs along the strips: |b · c| with b = (−ay, ax).
      const along = (cx: F, cy: F) => abs(ay.negate().mul(cx).add(ax.mul(cy)));
      const ends = (cx: F, cy: F) => smoothstep(0.35, 0.75, along(cx, cy));
      const rise = FURLONG.bankRise;
      const profile = (e: F) =>
        smoothstep(rise[0], rise[1], e).mul(smoothstep(FURLONG.bankFall, rise[1], e));
      const edgeBank = ends(nn.x, nn.y).mul(profile(v.edge)).toVar();
      const lineBank = float(0).toVar();
      const lineWho = int(-1).toVar();
      lines.forEach((l, i) => {
        If(l.count.greaterThan(0.5), () => {
          const b = ends(dirs[i]!.y.negate(), dirs[i]!.x).mul(profile(abs(q[i]!).sub(l.clearance)));
          If(b.greaterThan(lineBank), () => {
            lineBank.assign(b);
            lineWho.assign(i);
          });
        });
      });
      const bank = t4.y;
      const edgeKept = edgeBank.mul(keep);
      height.assign(
        town.mul(
          ridge
            .mul(head)
            .mul(keep)
            .add(bank.mul(max(edgeKept, lineBank))),
        ),
      );
      on.assign(town.mul(head).mul(keep));
      if (withGradient) {
        // The ridges' gradient (the swing's slope included); the fades' own slopes are left out.
        const dOff = swing
          .div(FURLONG.swingLength)
          .mul(bell)
          .mul(float(1).sub(tt.mul(tt)));
        const ds = vec2(ax, ay).sub(vec2(ay.negate(), ax).mul(dOff));
        const gRidge = ds
          .mul(
            ridgeAmp
              .mul(k)
              .mul(sin(s.mul(k)))
              .negate(),
          )
          .mul(town.mul(head).mul(keep));
        // The banks' gradient: along the boundary's normal or the winning line's.
        const dProfile = (e: F) => {
          const a0 = smoothstep(rise[0], rise[1], e);
          const b0 = smoothstep(FURLONG.bankFall, rise[1], e);
          const da = dsmooth(rise[0], rise[1], e);
          const db = dsmooth(FURLONG.bankFall, rise[1], e);
          return da.mul(b0).add(a0.mul(db));
        };
        const gBank = vec2(0).toVar();
        If(edgeKept.greaterThanEqual(lineBank), () => {
          gBank.assign(nn.negate().mul(ends(nn.x, nn.y).mul(dProfile(v.edge)).mul(keep).mul(bank)));
        }).Else(() => {
          lines.forEach((l, i) => {
            If(lineWho.equal(i), () => {
              const nrm = vec2(dirs[i]!.y.negate(), dirs[i]!.x);
              const sgn = select(q[i]!.lessThan(0), float(-1), float(1));
              gBank.assign(
                nrm.mul(
                  sgn.mul(
                    ends(nrm.x, nrm.y)
                      .mul(dProfile(abs(q[i]!).sub(l.clearance)))
                      .mul(bank),
                  ),
                ),
              );
            });
          });
        });
        const g2 = gRidge.add(gBank.mul(town));
        const g3 = e1.mul(g2.x).add(e2.mul(g2.y));
        gradient.assign(g3.sub(up.mul(dot(g3, up))));
        // The strip (one ridge and its two half furrows): a hash for its tone.
        const index = floor(s.div(spacing).add(0.5));
        strip.assign(
          hashBitsNode(
            cellHashNode(
              ivec3(int(index), int(slot), int(select(sideB, float(1), float(0)))) as I3,
              uint(TABLE_SEED) as U,
            ),
            3,
          ),
        );
      }
    });
    return { height: height as F, gradient: gradient as V3, strip: strip as F, on: on as F };
  }

  /** Texel `k` of the record in `slot`. */
  private load(slot: I, k: number): V4 {
    const i = slot.mul(TEXELS).add(k);
    return this.host.vec4(i as I) as unknown as V4;
  }

  /** The slot holding a field cell's record, −1 where none (inlined). */
  private lookup(cell: I3): I {
    const found = int(-1).toVar();
    const open = int(1).toVar();
    const h = int(cellHashNode(cell, uint(TABLE_SEED) as U).bitAnd(uint(SLOTS - 1))).toVar();
    const fc = vec3(cell).toVar();
    for (let p = 0; p < PROBES; p++) {
      If(open.equal(1), () => {
        const s = h.add(p).bitAnd(SLOTS - 1);
        const t0 = this.load(s as I, 0);
        If(t0.w.lessThan(0.5), () => {
          open.assign(0);
        }).ElseIf(t0.x.equal(fc.x).and(t0.y.equal(fc.y)).and(t0.z.equal(fc.z)), () => {
          found.assign(s);
          open.assign(0);
        });
      });
    }
    return found as unknown as I;
  }
}

/** The derivative of smoothstep(e0, e1, x) by x (e0 > e1 allowed). */
function dsmooth(e0: number, e1: number, x: F): F {
  const t = clamp(x.sub(e0).div(e1 - e0), 0, 1);
  return t.mul(float(1).sub(t)).mul(6 / (e1 - e0)) as F;
}

/** A record's texels at `o` of the table's floats. */
function pack(r: FurlongRecord, d: Float32Array, o: number): void {
  const put = (k: number, a: number, b: number, c: number, e: number) => {
    d[o + k * 4] = a;
    d[o + k * 4 + 1] = b;
    d[o + k * 4 + 2] = c;
    d[o + k * 4 + 3] = e;
  };
  put(0, r.cell[0], r.cell[1], r.cell[2], 1);
  put(1, wrap(r.site.x), wrap(r.site.y), wrap(r.site.z), r.spacing);
  put(2, r.e1.x, r.e1.y, r.e1.z, r.height);
  put(3, r.e2.x, r.e2.y, r.e2.z, r.phase);
  put(4, r.swing, r.bank, r.angleB, r.spacingB);
  put(5, r.phaseB, r.town[0], r.town[1], r.town[2]);
  const l0 = r.lines[0];
  const l1 = r.lines[1];
  put(6, l0 ? 4 : 0, l0?.clearance ?? 0, l1 ? 4 : 0, l1?.clearance ?? 0);
  for (const [k, l] of [
    [7, l0],
    [9, l1],
  ] as const) {
    const p = l?.points;
    put(k, p?.[0] ?? 0, p?.[1] ?? 0, p?.[2] ?? 0, p?.[3] ?? 0);
    put(k + 1, p?.[4] ?? 0, p?.[5] ?? 0, p?.[6] ?? 0, p?.[7] ?? 0);
  }
}

/**
 * `voronoi` of world/canopy.ts in TSL with what the furlongs need: the nearest site's cell, the
 * distance (m) to the bisector with the second nearest, and the second's site minus the first's
 * (m). Inlined.
 */
function voronoiNode(p: V3, seed: U): { cell: I3; edge: F; delta: V3 } {
  const size = FIELD_CELL;
  const q = p.div(size);
  const i = ivec3(floor(q)).toVar();
  const f = q.sub(floor(q)).toVar();
  const best = float(1e9).toVar();
  const second = float(1e9).toVar();
  const cell = ivec3(i).toVar();
  const r1 = vec3(0).toVar();
  const r2 = vec3(0).toVar();
  for (let dz = -1; dz <= 1; dz++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const c = i.add(ivec3(dx, dy, dz));
        const h = cellHashNode(c as I3, seed);
        const r = vec3(
          float(dx).add(hashBitsNode(h, 0).mul(0.8)).add(0.1),
          float(dy).add(hashBitsNode(h, 10).mul(0.8)).add(0.1),
          float(dz).add(hashBitsNode(h, 20).mul(0.8)).add(0.1),
        )
          .sub(f)
          .toVar();
        const d = dot(r, r).toVar();
        If(d.lessThan(best), () => {
          second.assign(best);
          r2.assign(r1);
          best.assign(d);
          r1.assign(r);
          cell.assign(c);
        }).ElseIf(d.lessThan(second), () => {
          second.assign(d);
          r2.assign(r);
        });
      }
  const gap = max(length(r2.sub(r1)), 1e-6);
  return {
    cell: cell as unknown as I3,
    edge: second.sub(best).div(gap.mul(2)).mul(size) as F,
    delta: r2.sub(r1).mul(size) as V3,
  };
}

/** For tests: the slot sequence's start of a cell, and the table's layout. */
export const FURLONG_TABLE_LAYOUT = { SLOTS, TEXELS, PROBES, slotOf };
/** The vec4s the table takes of the town ground's buffer. */
export const FURLONG_TABLE_VEC4S = SLOTS * TEXELS;

/**
 * A world's farmland for the terrain (WP-2.64a): the settlements' field systems over the coarse
 * maps (`maps` at `resolution` cells per face edge, as the graph's), with the drawn footpaths,
 * roads and rivers the fields split along and the graph's habitability.
 */
export function farmlandOf(
  graph: WorldGraph,
  maps: Omit<FieldMaps, 'resolution'>,
  resolution: number,
  radius: number,
  seed: WorldSeed,
  infra: InfraScene | null | undefined,
  rivers: RiverSegments | null | undefined,
): FarmlandWorld {
  return new FarmlandWorld({
    graph,
    maps: { ...maps, resolution },
    radius,
    seed,
    fieldSeed: canopySeed(seed),
    paths: infra?.pathSegments ?? null,
    roads: infra?.segments ?? null,
    rivers: rivers ?? null,
    habitability: (d) => habitabilityAt(graph.habitability, graph.resolution, d),
  });
}
