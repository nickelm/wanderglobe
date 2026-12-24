/**
 * The rock function (P-040, WP-2.69): which rock lies at a point of the world, below or above
 * today's surface, from the geological record. The twin of the one height function (Rule 12): a
 * pure function of direction and height plus a small record; nothing is stored per tile.
 *
 *   const rocks = new RockFunction(record);
 *   rocks.sample(dir, height, out);            // the rock at that height
 *   rocks.sample(dir, height, out, surface);   // within a cover's thickness of the surface, the cover
 *
 * The domain is looked up at the direction warped by noise of 1 to 5 km, so domain edges wander
 * and never show the coarse grid. Within the domain the bed plane through the column's top is
 * the datum plus the structural surface (the uplift's warp), a regional dip and folds; the stratigraphic coordinate `s` is the height above
 * that plane, and the units of the column lie below it (top first, the basement last, without
 * end). Above the column's top the top unit continues. Intrusions cut the column below their
 * roof. A cover lies on the surface: the rock function knows no surface, so a caller that asks
 * for covers passes the surface's height (the erosion, the kernel and the shader know theirs).
 *
 * Runs on the CPU. The erosion reads it on the GPU through the rock map (`rockMap.ts`, WP-2.70):
 * per global cell the parts that do not depend on height, so the erosion walks the column at its
 * current surface; the kernel's GPU version follows in WP-2.71 from the same record.
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import { Noise3 } from '../../core/noise';
import { rng } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { BASEMENT, INTRUSION_SLOTS, IntrusionKind } from './record';
import type { GeologyRecord } from './record';
import { RockKind } from './rocks';

/** The domain warp: wavelength and amplitude (m); P-040: edges warped by noise of 1 to 5 km. */
export const DOMAIN_WARP = { wavelength: 14_000, amplitude: 2_500 };

export interface RockSample {
  /** The rock at the point: the cover's within its thickness, else the bedrock's. */
  rock: RockKind;
  /** The bedrock at the point's height (the rock beneath a cover). */
  bedrock: RockKind;
  /** Whether a cover holds the point. */
  cover: boolean;
  /** Cover thickness at the point's direction (m; 0 for none). */
  coverDepth: number;
  domain: number;
  /** Index of the column's unit in the record's unit arrays; −1 inside an intrusion. */
  unit: number;
  /** Index of the intrusion holding the point; −1 for none. */
  intrusion: number;
  /** Depth below the column's top (m); negative above it. */
  depth: number;
  /** Stratigraphic coordinate: height above the bed plane through the column's top (m). */
  s: number;
  /** Bed index within the unit, counted down from its top by the unit's bed spacing. */
  stratum: number;
  /** Local dip of the beds (rad). */
  dip: number;
  /** The unit's hardness factor (1 inside an intrusion or a cover). */
  hardness: number;
}

export const newRockSample = (): RockSample => ({
  rock: RockKind.None,
  bedrock: RockKind.None,
  cover: false,
  coverDepth: 0,
  domain: 0,
  unit: -1,
  intrusion: -1,
  depth: 0,
  s: 0,
  stratum: 0,
  dip: 0,
  hardness: 1,
});

export class RockFunction {
  readonly record: GeologyRecord;
  private readonly warp: Noise3;
  private readonly warpFreq: number;
  private readonly warpAmp: number;
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  private readonly w = new Vec3d();

  constructor(record: GeologyRecord) {
    this.record = record;
    this.warp = new Noise3(rng(record.seed, 'geology').fork('warp'));
    this.warpFreq = record.radius / DOMAIN_WARP.wavelength;
    this.warpAmp = DOMAIN_WARP.amplitude / record.radius;
  }

  private cellOf(d: Readonly<Vec3d>): number {
    const n = this.record.n;
    const uv = directionToCubeFace(d, this.uv);
    const i = Math.min(n - 1, Math.max(0, Math.floor(uv.u * n)));
    const j = Math.min(n - 1, Math.max(0, Math.floor(uv.v * n)));
    return (uv.face * n + j) * n + i;
  }

  /** The coarse cell whose domain and cover rock hold direction `d` (after the warp). */
  warpedCell(d: Readonly<Vec3d>): number {
    const f = this.warpFreq;
    const x = d.x * f;
    const y = d.y * f;
    const z = d.z * f;
    const a = this.warpAmp;
    const wn = this.warp;
    const w = this.w.set(
      d.x + a * (wn.noise(x, y, z) + 0.5 * wn.noise(2 * x + 5.2, 2 * y, 2 * z)),
      d.y + a * (wn.noise(x + 31.7, y, z) + 0.5 * wn.noise(2 * x, 2 * y + 9.1, 2 * z)),
      d.z + a * (wn.noise(x, y + 47.3, z) + 0.5 * wn.noise(2 * x, 2 * y, 2 * z + 3.3)),
    );
    return this.cellOf(w);
  }

  /** The domain at direction `d`. */
  domainAt(d: Readonly<Vec3d>): number {
    return this.record.domain[this.warpedCell(d)]!;
  }

  /** A per-coarse-cell field at `d`: bilinear within the face, edges clamped. */
  private bilinear(v: Float32Array, d: Readonly<Vec3d>): number {
    const n = this.record.n;
    const uv = directionToCubeFace(d, this.uv);
    const x = Math.min(n - 1, Math.max(0, uv.u * n - 0.5));
    const y = Math.min(n - 1, Math.max(0, uv.v * n - 0.5));
    const i0 = Math.floor(x);
    const j0 = Math.floor(y);
    const i1 = Math.min(n - 1, i0 + 1);
    const j1 = Math.min(n - 1, j0 + 1);
    const tx = x - i0;
    const ty = y - j0;
    const base = uv.face * n * n;
    const a = v[base + j0 * n + i0]!;
    const b = v[base + j0 * n + i1]!;
    const c = v[base + j1 * n + i0]!;
    const e = v[base + j1 * n + i1]!;
    return (a + (b - a) * tx) * (1 - ty) + (c + (e - c) * tx) * ty;
  }

  /** Cover thickness at `d` (m). */
  coverDepthAt(d: Readonly<Vec3d>): number {
    return this.bilinear(this.record.coverDepth, d);
  }

  /** The structural surface at `d` (m): the uplift's warp of the beds. */
  structureAt(d: Readonly<Vec3d>): number {
    return this.bilinear(this.record.structure, d);
  }

  /** Height (m) of the bed plane through domain `k`'s column top at `d`, and the local dip into `out`. */
  planeAt(k: number, d: Readonly<Vec3d>, out?: RockSample): number {
    const r = this.record;
    const R = r.radius;
    const ax = r.domainAnchor[3 * k]!;
    const ay = r.domainAnchor[3 * k + 1]!;
    const az = r.domainAnchor[3 * k + 2]!;
    const dx = d.x - ax;
    const dy = d.y - ay;
    const dz = d.z - az;
    const gx = r.domainDip[3 * k]!;
    const gy = r.domainDip[3 * k + 1]!;
    const gz = r.domainDip[3 * k + 2]!;
    let plane = r.domainDatum[k]! + this.structureAt(d) - R * (dx * gx + dy * gy + dz * gz);
    let sx = -gx;
    let sy = -gy;
    let sz = -gz;
    const amp = r.domainFoldAmp[k]!;
    if (amp > 0) {
      const ux = r.domainFoldAxis[3 * k]!;
      const uy = r.domainFoldAxis[3 * k + 1]!;
      const uz = r.domainFoldAxis[3 * k + 2]!;
      const kw = (2 * Math.PI) / r.domainFoldWave[k]!;
      const ph = kw * R * (dx * ux + dy * uy + dz * uz) + r.domainFoldPhase[k]!;
      plane += amp * exact.sin(ph);
      const slope = amp * kw * exact.cos(ph);
      sx += slope * ux;
      sy += slope * uy;
      sz += slope * uz;
    }
    if (out) out.dip = exact.atan(Math.sqrt(sx * sx + sy * sy + sz * sz));
    return plane;
  }

  /** The intrusion holding (d, h) among those listed at coarse cell `c`, or −1. */
  private intrusionAt(c: number, d: Readonly<Vec3d>, h: number): number {
    const r = this.record;
    for (let s = 0; s < INTRUSION_SLOTS; s++) {
      const i = r.cellIntrusion[c * INTRUSION_SLOTS + s]! - 1;
      if (i < 0) break;
      if (h >= r.intrusionRoof[i]!) continue;
      if (this.intrusionContains(i, d)) return i;
    }
    return -1;
  }

  /**
   * The intrusions whose plan holds direction `d`, in the order the rock function tries them
   * (each holds the points below its roof): the erosion's rock map stores them per cell.
   */
  intrusionsAt(d: Readonly<Vec3d>): number[] {
    const r = this.record;
    const out: number[] = [];
    if (r.intrusionCount === 0) return out;
    const c = this.cellOf(d);
    for (let s = 0; s < INTRUSION_SLOTS; s++) {
      const i = r.cellIntrusion[c * INTRUSION_SLOTS + s]! - 1;
      if (i < 0) break;
      if (this.intrusionContains(i, d)) out.push(i);
    }
    return out;
  }

  /** Whether intrusion `i`'s plan holds direction `d`. */
  private intrusionContains(i: number, d: Readonly<Vec3d>): boolean {
    const r = this.record;
    const R = r.radius;
    const ax = r.intrusionA[3 * i]!;
    const ay = r.intrusionA[3 * i + 1]!;
    const az = r.intrusionA[3 * i + 2]!;
    const bx = r.intrusionB[3 * i]!;
    const by = r.intrusionB[3 * i + 1]!;
    const bz = r.intrusionB[3 * i + 2]!;
    const dx = d.x - ax;
    const dy = d.y - ay;
    const dz = d.z - az;
    const rad = r.intrusionRadius[i]! / R;
    switch (r.intrusionKind[i]) {
      case IntrusionKind.Pluton: {
        // Local axes: the major axis b, the minor a × b.
        const mx = ay * bz - az * by;
        const my = az * bx - ax * bz;
        const mz = ax * by - ay * bx;
        const u = (dx * bx + dy * by + dz * bz) / rad;
        const v = (dx * mx + dy * my + dz * mz) / (r.intrusionMinor[i]! / R);
        return u * u + v * v <= 1;
      }
      case IntrusionKind.Sliver: {
        const ex = bx - ax;
        const ey = by - ay;
        const ez = bz - az;
        const l2 = ex * ex + ey * ey + ez * ez;
        const t = l2 > 0 ? Math.min(1, Math.max(0, (dx * ex + dy * ey + dz * ez) / l2)) : 0;
        const px = dx - t * ex;
        const py = dy - t * ey;
        const pz = dz - t * ez;
        return px * px + py * py + pz * pz <= rad * rad;
      }
      default:
        return dx * dx + dy * dy + dz * dz <= rad * rad;
    }
  }

  /**
   * The rock at direction `d` (unit) and height `h` (m) into `out`. With `surface` (the ground's
   * height at `d`), a point within the cover's thickness under it takes the cover.
   */
  sample(d: Readonly<Vec3d>, h: number, out: RockSample, surface?: number): RockSample {
    const r = this.record;
    const wc = this.warpedCell(d);
    const k = r.domain[wc]!;
    out.domain = k;
    // The cover over the bedrock.
    const coverRock = r.cover[wc]!;
    out.coverDepth = coverRock ? Math.max(0, this.coverDepthAt(d)) : 0;
    out.cover = surface !== undefined && out.coverDepth > 0 && h > surface - out.coverDepth;
    // The column under the bed plane.
    const plane = this.planeAt(k, d, out);
    out.s = h - plane;
    out.depth = -out.s;
    const intr = r.intrusionCount > 0 ? this.intrusionAt(this.cellOf(d), d, h) : -1;
    out.intrusion = intr;
    if (intr >= 0) {
      out.unit = -1;
      out.bedrock = r.intrusionRock[intr] as RockKind;
      out.stratum = 0;
      out.hardness = 1;
    } else {
      const col = r.domainColumn[k]!;
      const start = r.columnStart[col]!;
      const len = r.columnLength[col]!;
      let top = 0;
      let u = start;
      const depth = Math.max(0, out.depth);
      for (let q = 0; q < len; q++) {
        u = start + q;
        const t = r.unitThickness[u]!;
        if (depth < top + t || t >= BASEMENT || q === len - 1) break;
        top += t;
      }
      out.unit = u;
      out.bedrock = r.unitRock[u] as RockKind;
      out.stratum = Math.floor((out.depth - top) / Math.max(1, r.unitBed[u]!));
      out.hardness = r.unitHardness[u]!;
    }
    out.rock = out.cover ? (coverRock as RockKind) : out.bedrock;
    return out;
  }

  /** The cover rock at `d` (0 for none). */
  coverAt(d: Readonly<Vec3d>): RockKind {
    return this.record.cover[this.warpedCell(d)] as RockKind;
  }
}
