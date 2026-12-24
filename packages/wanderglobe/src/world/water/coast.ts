/**
 * The sea at a coast: how far its tide rises and falls and how strong its waves run, from the
 * shape of the water before it. Both are fields of the global grid's height alone, so every reader
 * gets the same sea: the deltas' forms, the estuaries, the intertidal zone and the water's drawing.
 *
 * Tides: an open ocean's own range is about a meter and varies over a thousand kilometers round
 * its nodes; a wide shelf and a bay that narrows raise it, a sea with little connection loses it.
 * Waves: they grow with the open water before the coast, the fetch.
 */
import * as exact from '../../core/exact';
import { CubeGrid } from '../../core/cubeGrid';
import { cubeFaceUvToDirection } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { Noise3 } from '../../core/noise';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { bicubicMapSampler } from './ground';
import { smoothstep } from './hydraulics';

export const COAST_TUNING = {
  /** Cells per face side of the tide's field. */
  n: 96,
  /** An open ocean's tidal range (m), least and greatest. */
  open: [0.5, 1.9] as [number, number],
  /** A shelf shallower than this (m) raises the tide, by at most this factor. */
  shelf: 110,
  shelfGain: 1.1,
  /** Land round a bay raises it further. */
  bayGain: 1.9,
  bayRadius: 45_000,
  /** A sea of less than this share of the sphere has hardly a tide, one above the other its own. */
  basin: [0.004, 0.06] as [number, number],
  range: [0.15, 9] as [number, number],
  /** Fetch: rays per direction, the farthest counted (m), the step (m). */
  rays: 20,
  fetch: 500_000,
  step: 12_000,
};

export class Coast {
  /** Tidal range (m) per cell of a grid of `COAST_TUNING.n`² cells per face; land takes its shore's. */
  readonly tide: Float32Array;
  readonly n = COAST_TUNING.n;
  private readonly sea: (d: Readonly<Vec3d>) => number;
  private readonly read: (d: Readonly<Vec3d>) => number;

  constructor(
    height: Float32Array,
    n: number,
    private readonly radius: number,
    seed: WorldSeed,
    /** The ground as the terrain draws it (`drawnGround.ts`); the global grid's without. */
    private readonly ground?: (d: Readonly<Vec3d>) => number,
    /** The tide's field where it is known already. */
    tide?: Float32Array,
  ) {
    this.sea = bicubicMapSampler(height, n);
    this.tide = tide ?? this.tides(seed);
    this.read = bicubicMapSampler(this.tide, this.n);
  }

  /** Tidal range at `d`, from low water to high (m). */
  tidalRange(d: Readonly<Vec3d>): number {
    const [lo, hi] = COAST_TUNING.range;
    return Math.min(hi, Math.max(lo, this.read(d)));
  }

  private tides(seed: WorldSeed): Float32Array {
    const t = COAST_TUNING;
    const n = this.n;
    const count = 6 * n * n;
    const grid = new CubeGrid(n);
    const noise = new Noise3(rng(seed, 'tides'));
    const depth = new Float32Array(count);
    const dirs = new Float64Array(3 * count);
    const d = new Vec3d();
    for (let c = 0; c < count; c++) {
      const face = Math.floor(c / (n * n)) as CubeFace;
      const r = c - face * n * n;
      cubeFaceUvToDirection(face, ((r % n) + 0.5) / n, (Math.floor(r / n) + 0.5) / n, d);
      dirs[3 * c] = d.x;
      dirs[3 * c + 1] = d.y;
      dirs[3 * c + 2] = d.z;
      depth[c] = -this.sea(d);
    }
    // Seas: connected water, by size.
    const basin = new Int32Array(count).fill(-1);
    const size: number[] = [];
    const nb = new Int32Array(4);
    for (let c = 0; c < count; c++) {
      if (depth[c]! <= 0 || basin[c]! >= 0) continue;
      const id = size.length;
      const stack = [c];
      basin[c] = id;
      let cells = 0;
      while (stack.length > 0) {
        const q = stack.pop()!;
        cells++;
        for (let k = 0; k < 4; k++) nb[k] = grid.neighbors4[4 * q + k]!;
        for (const o of nb)
          if (o >= 0 && depth[o]! > 0 && basin[o]! < 0) {
            basin[o] = id;
            stack.push(o);
          }
      }
      size.push(cells / count);
    }
    const cell = ((Math.PI / 2) * this.radius) / n;
    const reach = Math.max(1, Math.round(t.bayRadius / cell));
    // Shares of land and of shelf round each cell: box means over the neighbor graph.
    let land = Float32Array.from(depth, (z) => (z <= 0 ? 1 : 0));
    let shelf = Float32Array.from(depth, (z) => (z > 0 && z < t.shelf ? 1 : 0));
    const near = grid.neighbors4;
    const spread = (v: Float32Array, w: Float32Array): void => {
      for (let c = 0, k = 0; c < count; c++, k += 4)
        w[c] =
          (2 * v[c]! + v[near[k]!]! + v[near[k + 1]!]! + v[near[k + 2]!]! + v[near[k + 3]!]!) / 6;
    };
    let spare = new Float32Array(count);
    for (let i = 0; i < 2 * reach * reach; i++) {
      spread(land, spare);
      [land, spare] = [spare, land];
      spread(shelf, spare);
      [shelf, spare] = [spare, shelf];
    }
    let out = new Float32Array(count);
    const known = new Uint8Array(count);
    for (let c = 0; c < count; c++) {
      const b = basin[c]!;
      if (b < 0) continue;
      const x = dirs[3 * c]!;
      const y = dirs[3 * c + 1]!;
      const z = dirs[3 * c + 2]!;
      const node = Math.min(1, 1.7 * Math.abs(noise.noise(1.6 * x + 5, 1.6 * y, 1.6 * z)));
      const own = t.open[0] + (t.open[1] - t.open[0]) * node;
      const bay = smoothstep(0.5, 0.85, land[c]!);
      const gain = (1 + t.shelfGain * smoothstep(0.15, 0.7, shelf[c]!)) * (1 + t.bayGain * bay);
      out[c] = own * gain * (0.08 + 0.92 * smoothstep(t.basin[0], t.basin[1], size[b]!));
      known[c] = 1;
    }
    // Land takes its nearest shore's tide, for the readers that stand on it.
    for (let i = 0; i < 6; i++) {
      const next = Float32Array.from(out);
      const was = Uint8Array.from(known);
      for (let c = 0; c < count; c++) {
        if (was[c]) continue;
        let s = 0;
        let w = 0;
        for (let k = 0; k < 4; k++) {
          const o = grid.neighbors4[4 * c + k]!;
          if (was[o]) {
            s += out[o]!;
            w++;
          }
        }
        if (w > 0) {
          next[c] = s / w;
          known[c] = 1;
        }
      }
      out = next;
    }
    return out;
  }

  /**
   * The height of the waves that reach the coast at `d` in an ordinary storm (m), from the open
   * water in every direction. `sea` reads the ground's height; the fields made of thousands of
   * coasts give a cheaper one.
   */
  waveHeight(d: Readonly<Vec3d>, sea = this.sea): number {
    const t = COAST_TUNING;
    const e = new Vec3d(0, 1, 0).cross(d);
    if (e.length() < 1e-9) e.set(1, 0, 0);
    e.normalize();
    const n = new Vec3d(d.x, d.y, d.z).cross(e);
    const p = new Vec3d();
    let sum = 0;
    for (let i = 0; i < t.rays; i++) {
      const a = (2 * Math.PI * i) / t.rays;
      const cx = exact.cos(a);
      const sx = exact.sin(a);
      let x = 0;
      // Three cells off the shore before land ends a ray.
      for (let s = t.step; s <= t.fetch; s += t.step) {
        const th = s / this.radius;
        p.copy(d)
          .scale(exact.cos(th))
          .addScaled(e, exact.sin(th) * cx)
          .addScaled(n, exact.sin(th) * sx);
        if (sea(p) > 0) break;
        x = s;
      }
      sum += Math.sqrt(x);
    }
    return (0.0085 * sum) / t.rays;
  }

  /** The sea floor's or ground's height at `d` (m), where the shore is drawn. */
  heightAt(d: Readonly<Vec3d>): number {
    return this.ground ? this.ground(d) : this.sea(d);
  }
}
