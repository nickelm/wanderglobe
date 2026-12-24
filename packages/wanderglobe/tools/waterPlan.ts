/**
 * The plan view of `waterMap.preview.ts`: the twin's final ground on a square grid, shaded from
 * the northwest, tinted by biome and height, the rivers by the distance to the index's segments,
 * the lakes and the sea by their levels.
 */
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { directionToCubeFace } from '../src/core/coords';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';
import { squareAround } from './editsTwin';
import type { WaterWorld } from './waterWorld';

/** Biome tints (0–255), by Biome. */
const TINT: Record<number, [number, number, number]> = {
  4: [226, 234, 240],
  5: [168, 164, 132],
  6: [96, 126, 88],
  7: [160, 170, 98],
  8: [104, 146, 74],
  9: [84, 132, 80],
  10: [176, 162, 128],
  11: [214, 184, 124],
  12: [158, 152, 96],
  13: [184, 170, 92],
  14: [110, 150, 70],
  15: [66, 122, 62],
  16: [160, 156, 148],
  17: [86, 128, 86],
  18: [90, 122, 78],
  19: [178, 150, 116],
  20: [190, 122, 84],
  21: [190, 178, 150],
  22: [136, 134, 92],
  23: [112, 138, 90],
};

/** The global grid's cell under `d`. */
export function cellOf(d: Readonly<Vec3d>, n: number): number {
  const q = directionToCubeFace(d);
  const i = Math.min(n - 1, Math.max(0, Math.floor(q.u * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(q.v * n)));
  return (q.face * n + j) * n + i;
}

/** Distance (m) from `d` past the bank of the nearest river segment (negative inside). */
export function riverPast(w: WaterWorld): (d: Readonly<Vec3d>) => number {
  const cache = new Map<string, number[]>();
  const R = w.params.radius;
  const source = w.water?.source ?? w.index;
  const extra = w.water?.source.extra;
  return (d) => {
    const t = tileForDirection(d, 9);
    const key = tileKeyString(t);
    let ids = cache.get(key);
    if (!ids) cache.set(key, (ids = source.forTile(t, 700, R)));
    const data = source.segments.data;
    let best = 1e9;
    for (const s of ids) {
      // In a lake no river is drawn: the lake is.
      if (extra && (extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) !== 0) continue;
      const o = s * RIVER_SEGMENT_FIELDS;
      const bx = data[o + 3]! - data[o]!;
      const by = data[o + 4]! - data[o + 1]!;
      const bz = data[o + 5]! - data[o + 2]!;
      const px = d.x - data[o]!;
      const py = d.y - data[o + 1]!;
      const pz = d.z - data[o + 2]!;
      const l2 = bx * bx + by * by + bz * bz;
      const t1 = l2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / l2)) : 0;
      const dist = Math.hypot(px - t1 * bx, py - t1 * by, pz - t1 * bz) * R;
      const hw = 0.5 * (data[o + 6]! + (data[o + 7]! - data[o + 6]!) * t1);
      best = Math.min(best, dist - hw);
    }
    return best;
  };
}

export async function planView(
  w: WaterWorld,
  c: Readonly<Vec3d>,
  width: number,
  px: number,
): Promise<Uint8Array> {
  const R = w.params.radius;
  // Points a few to a data tile (12 km), the square's far edge among them.
  const half = width / 2 + 200;
  await w.twin.load(squareAround(c, half, R, (2 * half) / Math.ceil((2 * half) / 500)));
  const up = new Vec3d(c.x, c.y, c.z);
  const e = new Vec3d(0, 1, 0).cross(up).normalize();
  const n = up.clone().cross(e);
  const step = width / px;
  const h = new Float32Array((px + 1) * (px + 1));
  const water = new Uint8Array((px + 1) * (px + 1));
  const tint = new Uint8Array(3 * (px + 1) * (px + 1));
  const d = new Vec3d();
  const past = riverPast(w);
  const gn = w.global.n;
  const f = w.global.finish;
  for (let j = 0; j <= px; j++)
    for (let i = 0; i <= px; i++) {
      const x = -width / 2 + i * step;
      const y = width / 2 - j * step;
      d.copy(up)
        .addScaled(e, x / R)
        .addScaled(n, y / R)
        .normalize();
      const q = j * (px + 1) + i;
      const g = w.twin.final(d);
      const river = w.twin.river;
      const lake = w.twin.lake(d);
      const p = past(d);
      let z = g;
      if (g <= 0) {
        water[q] = 1;
        z = 0;
      } else if (lake > g) {
        water[q] = 2;
        z = lake;
      } else if (w.water && river > g) {
        water[q] = 3;
        z = river;
      } else if (w.water ? p < 0 && step > 6 : p < 0.6 * step) water[q] = 3;
      h[q] = z;
      const b = f.biome[cellOf(d, gn)]!;
      const t = TINT[b] ?? [150, 150, 130];
      tint.set(t, q * 3);
    }
  const ex = Number(process.env.EX ?? 1.6);
  const rgb = new Uint8Array(px * px * 3);
  for (let j = 0; j < px; j++)
    for (let i = 0; i < px; i++) {
      const q = j * (px + 1) + i;
      const gx = ((h[q + 1]! - h[q]!) / step) * ex;
      const gy = ((h[q]! - h[q + px + 1]!) / step) * ex;
      // Light from the northwest, 40 degrees up.
      const len = Math.hypot(gx, gy, 1);
      const lit = Math.max(0, (0.54 * gx - 0.54 * gy + 0.643) / len);
      const k = 0.35 + 1.05 * lit;
      const o = (j * px + i) * 3;
      const c3 =
        water[q] === 0 ? [tint[q * 3]!, tint[q * 3 + 1]!, tint[q * 3 + 2]!] : [52, 104, 142];
      const kk = water[q] === 0 ? k : 0.75 + 0.35 * lit;
      for (let a = 0; a < 3; a++) rgb[o + a] = Math.min(255, Math.max(0, c3[a]! * kk));
    }
  return rgb;
}
