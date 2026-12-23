/**
 * The small standing waters below the global grid's reach: kettle ponds in the ground an ice sheet
 * left, crater lakes and hot springs in volcanic country (`poolSites.ts`). `WaterPools` lists them
 * for the world (`features`, `near`) and hands the tile kernel the records that reach a tile
 * (`block`), which `poolsWgsl.ts` shapes and fills.
 *
 * Kettles stand on the landform stamps' lattice (`graph/landforms.ts`), whose gates and swarms
 * decide where there may be one; here each gets its form. Their sizes are skewed (many small, few
 * large), their outline is a union of one to three lobes, and a kettle gives way to a larger claim
 * within reach, so two never cut into each other. Some are dry and some are bogs. One that a
 * stream's or river's valley would open is left out. A kettle's water level comes from the ground
 * the kernel draws round it, so the list gives it as NaN.
 */
import { CUBE_FACES } from '../../core/coords';
import type { TileKey } from '../../core/tiles';
import { texelSizeAtLevel, tileForDirection, tileKeyString } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { candidateCenter, eastNorth, LandformKind, stampCandidate } from '../graph/landforms';
import type { StampCandidate, StampLayout } from '../graph/landforms';
import type { WaterFields } from './fields';
import { planGround } from './drawnGround';
import { hash3 } from './hash';
import type { WaterPlanInput } from './plan';
import type { SegmentPool } from './pool';
import { POOL_RECORD, PoolKind, PoolSiter, PR } from './poolSites';
import type { KeepOut, PoolFeature, PoolSite } from './poolSites';
import type { SegmentBins } from './segmentBins';
import { segmentDistance, tileCap } from './segmentBins';
import type { StreamNetwork } from './streams';
import { WATER_RECORD, WR } from './tileWater';

export type { PoolFeature } from './poolSites';

export const KETTLES = {
  /** Share of the lattice's kettles that stand at all. */
  keep: 0.55,
  /** Water radius (m): least, most, and the exponent of its skewed draw. */
  radius: [38, 165] as [number, number],
  skew: 0.46,
  /** Shares of dry hollows and of bogs. */
  dry: 0.26,
  bog: 0.24,
  /** Ground kept between two kettles' water (m). */
  apart: 130,
  /** How far past its water a kettle's banks reach (m). */
  banks: 230,
  /** The steepest the global ground may stand under one (m/m): a kettle holds no water on a slope. */
  slope: 0.05,
  /** The finest tiles only: coarser ones do not resolve them. */
  level: 5,
};

/** The order the kernel takes the sites' records in, by kind. */
const ORDER: Record<number, number> = {
  [PoolKind.SpringField]: 0,
  [PoolKind.Crater]: 1,
  [PoolKind.SpringPool]: 2,
};

/** What a kettle of the lattice is made of. */
interface Kettle {
  center: Vec3d;
  /** Farthest its water comes from the center (m). */
  extent: number;
  record: number[];
}

export class WaterPools {
  /** The world's crater lakes and hot-spring fields. */
  readonly features: readonly PoolFeature[];
  /** Volcanic ground (km²) they stand on. */
  readonly volcanicKm2: number;
  private readonly sites: readonly PoolSite[];
  private gates: Uint32Array | null = null;
  private layout: StampLayout | null = null;
  private reaches: ((k: TileKey) => Float32Array) | null = null;
  private readonly near6 = new Map<string, Float32Array>();
  private readonly radius: number;
  private readonly ground: (d: Readonly<Vec3d>) => number;
  readonly stats = { ms: 0, tiles: 0, records: 0 };

  constructor(
    input: WaterPlanInput,
    fields: WaterFields,
    pool: SegmentPool,
    rivers: SegmentBins,
    streams: StreamNetwork | null,
    keepOut: readonly KeepOut[],
    private readonly salt: number,
  ) {
    const siter = new PoolSiter(input, fields, pool, rivers, streams, keepOut, salt);
    this.sites = siter.sites;
    this.features = siter.sites.map((s) => s.feature);
    this.volcanicKm2 = siter.volcanicKm2;
    this.radius = input.radius;
    this.ground = planGround(input.height, input.n, input.drawn);
  }

  /** Whether the global ground within `m` of `p` rises by less than `KETTLES.slope`. */
  private level(p: Readonly<Vec3d>, m: number): boolean {
    const e = new Vec3d();
    const n = new Vec3d();
    eastNorth(p, e, n);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i;
      const q = new Vec3d(p.x, p.y, p.z)
        .addScaled(e, (m * Math.cos(a)) / this.radius)
        .addScaled(n, (m * Math.sin(a)) / this.radius)
        .normalize();
      const h = this.ground(q);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return hi - lo < 2 * m * KETTLES.slope;
  }

  /**
   * The lattice the kettles stand on: the landform stamps' layout and gates, which the tile
   * synthesizer builds. Without it there are no kettles.
   */
  useStamps(layout: StampLayout, gates: Uint32Array): void {
    this.layout = layout;
    this.gates = gates;
  }

  /** Where a tile's reaches come from (`TileWater.records`), for the kettles' distance to them. */
  useReaches(records: (k: TileKey) => Float32Array): void {
    this.reaches = records;
  }

  /** Whether the valley of a river or stream reaches within `extent` m of `p`. */
  private opened(p: Readonly<Vec3d>, extent: number): boolean {
    if (!this.reaches) return false;
    const k = tileForDirection(p, 6);
    const key = tileKeyString(k);
    let recs = this.near6.get(key);
    if (!recs) {
      if (this.near6.size > 64) this.near6.clear();
      this.near6.set(key, (recs = this.reaches(k)));
    }
    for (let i = 0; i < recs.length / WATER_RECORD; i++) {
      const o = i * WATER_RECORD;
      const half = Math.max(recs[o + WR.halfA]!, recs[o + WR.halfB]!);
      const floor = Math.max(
        recs[o + WR.leftA]!,
        recs[o + WR.leftB]!,
        recs[o + WR.rightA]!,
        recs[o + WR.rightB]!,
      );
      // Past the distance at which the kernel lets the hills back in (`waterNear`).
      const calm = half + floor + (recs[o + WR.kind] === 1 ? 230 : 680);
      const reach = Math.min(recs[o + WR.reach]!, calm);
      if (segmentDistance(recs, i, p, this.radius, WATER_RECORD) < extent + reach) return true;
    }
    return false;
  }

  /** The form of an accepted candidate, a pure function of its hashes. */
  private kettle(L: StampLayout, c: StampCandidate): Kettle {
    const t = KETTLES;
    const id = (c.i * 8191 + c.j * 6 + c.face) | 0;
    const u = (k: number) => hash3(id, k, this.salt);
    const r = Math.min(t.radius[1], t.radius[0] * (1 - u(1)) ** -t.skew);
    const lobes = 1 + (u(2) < 0.38 + 0.004 * r ? 1 : 0) + (u(3) < 0.12 + 0.003 * r ? 1 : 0);
    const bearing = 2 * Math.PI * u(4);
    const lobe = (k: number, a: number) => {
      const q = r * (0.5 + 0.42 * u(5 + k));
      const far = 0.75 * r + 0.55 * q;
      return [far * Math.cos(a), far * Math.sin(a), q] as const;
    };
    const two = lobes > 1 ? lobe(0, bearing) : ([0, 0, 0] as const);
    // The third lobe on the far side of the first, or beyond the second in a chain.
    const turn = Math.PI + 1.8 * (u(8) - 0.5);
    const three = lobes > 2 ? lobe(1, bearing + turn) : ([0, 0, 0] as const);
    const extent =
      1.15 *
      Math.max(r, Math.hypot(two[0], two[1]) + two[2], Math.hypot(three[0], three[1]) + three[2]);
    const v = u(9);
    const kind = v < t.dry ? PoolKind.DryHollow : v < t.dry + t.bog ? PoolKind.Bog : PoolKind.Pond;
    const center = candidateCenter(L, c);
    const rec = new Array<number>(POOL_RECORD).fill(0);
    rec[PR.x] = center.x;
    rec[PR.y] = center.y;
    rec[PR.z] = center.z;
    rec[PR.reach] = extent + t.banks;
    rec[PR.kind] = kind;
    rec[PR.phase] = 100 * u(10);
    rec[PR.r] = r;
    rec[PR.x2] = two[0];
    rec[PR.y2] = two[1];
    rec[PR.r2] = two[2];
    // The water's drop under the lowest ground round it, and its depth.
    rec[PR.level] = (kind === PoolKind.Bog ? 0.4 : 0.8) + 2.4 * u(11) * u(12);
    rec[PR.depth] = (1.2 + 0.018 * r) * (0.7 + 0.9 * u(13));
    rec[PR.x3] = three[0];
    rec[PR.y3] = three[1];
    rec[PR.r3] = three[2];
    rec[PR.bank] = 0.6 + 1.1 * u(14);
    return { center, extent, record: rec };
  }

  /** The kettles whose centers lie within `radius` m of `d`. */
  private kettles(d: Readonly<Vec3d>, radius: number): Kettle[] {
    const L = this.layout;
    const gates = this.gates;
    if (!L || !gates) return [];
    const R = this.radius;
    const kind = LandformKind.Kettle;
    const sub = L.sub[kind]!;
    const n = L.n;
    const nm = n * sub;
    const out: Kettle[] = [];
    const cos = Math.cos(radius / R);
    const known = new Map<number, (Kettle & { rank: number }) | null>();
    /** The kettle a lattice cell claims before its neighbors are asked. */
    const claim = (face: number, i: number, j: number) => {
      const key = (face * nm + j) * nm + i;
      let k = known.get(key);
      if (k !== undefined) return k;
      k = null;
      const c = stampCandidate(L, gates, kind, face, i, j);
      if (c.accept && hash3(key | 0, 15, this.salt) < KETTLES.keep) {
        const made = this.kettle(L, c);
        k = { ...made, rank: made.record[PR.r]! + hash3(key | 0, 16, this.salt) };
      }
      known.set(key, k);
      return k;
    };
    // The most two kettles' waters may stand apart and still claim the same ground, in cells.
    const cellM = ((Math.PI / 2) * R) / nm;
    const claims = Math.ceil((2 * 2.1 * KETTLES.radius[1] + KETTLES.apart) / (0.7 * cellM));
    for (let face = 0; face < 6; face++) {
      const f = CUBE_FACES[face as 0]!;
      const dn = d.dot(f.normal);
      if (dn <= 0.5) continue;
      const u = (Math.atan(d.dot(f.uAxis) / dn) / (Math.PI / 4) + 1) / 2;
      const v = (Math.atan(d.dot(f.vAxis) / dn) / (Math.PI / 4) + 1) / 2;
      const m = Math.ceil(radius / (0.7 * cellM * sub)) + 1;
      const gu = Math.floor(u * n);
      const gv = Math.floor(v * n);
      for (let gj = Math.max(0, gv - m); gj <= Math.min(n - 1, gv + m); gj++)
        for (let gi = Math.max(0, gu - m); gi <= Math.min(n - 1, gu + m); gi++) {
          if (((gates[((face * n + gj) * n + gi) * 2 + 1]! >>> 24) & (1 << kind)) === 0) continue;
          for (let q = 0; q < sub * sub; q++) {
            const i = gi * sub + (q % sub);
            const j = gj * sub + Math.floor(q / sub);
            const k = claim(face, i, j);
            if (!k || k.center.dot(d) < cos) continue;
            let stands = true;
            for (let dj = -claims; dj <= claims && stands; dj++)
              for (let di = -claims; di <= claims && stands; di++) {
                if ((di === 0 && dj === 0) || i + di < 0 || j + dj < 0) continue;
                if (i + di >= nm || j + dj >= nm) continue;
                const o = claim(face, i + di, j + dj);
                if (!o || o.rank <= k.rank) continue;
                if (o.center.distanceTo(k.center) * R < o.extent + k.extent + KETTLES.apart)
                  stands = false;
              }
            // The lattices of two faces do not see each other's kettles: none at a face's edge.
            const edge = 0.5 * (KETTLES.apart + 2 * k.extent) + 20;
            if (
              Math.min(i, j, nm - 1 - i, nm - 1 - j) * 0.7 * cellM < edge ||
              !stands ||
              !this.level(k.center, k.extent + 120) ||
              this.opened(k.center, k.extent)
            )
              continue;
            out.push(k);
          }
        }
    }
    return out;
  }

  /**
   * The small waters within `radius` m of `d`, nearest first. Kettle ponds are among them once the
   * tile synthesizer has given the stamps' gates; dry hollows and bogs are not listed.
   */
  near(d: Readonly<Vec3d>, radius: number): PoolFeature[] {
    const cos = Math.cos(radius / this.radius);
    const dot = (p: readonly [number, number, number]) => p[0] * d.x + p[1] * d.y + p[2] * d.z;
    const out: PoolFeature[] = this.features.filter((f) => dot(f.point) >= cos);
    for (const k of this.kettles(d, radius))
      if (k.record[PR.kind] === PoolKind.Pond)
        out.push({
          kind: 'kettle',
          point: [k.center.x, k.center.y, k.center.z],
          level: NaN,
          radius: k.record[PR.r]!,
        });
    return out.sort((a, b) => dot(b.point) - dot(a.point));
  }

  /**
   * The records that reach tile `k`: the forms with outskirts first, so that what they do to the
   * ground is done when a pool beside them sets its rim.
   */
  records(k: TileKey): number[][] {
    const R = this.radius;
    const cap = tileCap(k);
    const texel = texelSizeAtLevel(k.level, R);
    const span = cap.angle * R;
    const out: number[][] = [];
    for (const s of this.sites) {
      const p = s.records[0]!;
      const c = cap.center;
      const dot = c.x * p[0]! + c.y * p[1]! + c.z * p[2]!;
      if (dot < Math.cos(Math.min(3, (span + s.reach + 60) / R))) continue;
      // A crater needs its water two texels across; a field shows its apron only on the finest.
      const across = 2 * (s.feature.kind === 'crater-lake' ? s.feature.radius : 100);
      if (across > texel) out.push(...s.records);
    }
    out.sort((a, b) => ORDER[a[PR.kind]!]! - ORDER[b[PR.kind]!]!);
    if (k.level >= KETTLES.level)
      for (const q of this.kettles(cap.center, span + 2.4 * KETTLES.radius[1] + KETTLES.banks))
        if (2 * q.record[PR.r]! > texel) out.push(q.record);
    return out;
  }

  /** A tile's block for the kernel's storage buffer: the records' count, then the records. */
  block(k: TileKey): Float32Array {
    const t0 = performance.now();
    const recs = this.records(k);
    const out = new Float32Array(1 + recs.length * POOL_RECORD);
    out[0] = recs.length;
    recs.forEach((r, i) => out.set(r, 1 + i * POOL_RECORD));
    this.stats.tiles++;
    this.stats.records += recs.length;
    this.stats.ms += performance.now() - t0;
    return out;
  }
}
