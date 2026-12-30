/**
 * The regions of a body, and which of them a garment covers (P-051).
 *
 * The lines between regions run where garments end, on planes of the bind pose: arms are level in
 * it and legs upright. A region that lies wholly beneath a worn piece is left out of the drawn
 * body, so no skin can show through; a region covered in part stays.
 */
import type { Rig } from '../../src/game/animation';
import { BODY_REGIONS } from '../../src/game/items/types';
import type { BodyRegion } from '../../src/game/items/types';
import { TriangleTree } from './fitGeometry';
import { cutAlong, plane } from './regionsCut';
import type { Field } from './regionsCut';
import { pickVertices, positionsAt, smoothNormals, triangleCount, weld } from './skinMesh';
import type { MeshData } from './skinMesh';

/** Where one frame's regions meet: heights and distances from the middle in the bind pose (m). */
export interface RegionLines {
  /** A point of the plane between neck and trunk and the way up from it: low in front. */
  neck: {
    point: readonly [number, number, number];
    up: readonly [number, number, number];
    /** Farther from the middle than this lie the shoulders: 0.105 m, more for a wider head. */
    half?: number;
  };
  /** The plane between head and neck: under the chin, over the nape. */
  chin: { point: readonly [number, number, number]; up: readonly [number, number, number] };
  /** Shoulders lie further out than this and above `armpit`. */
  shoulder: number;
  armpit: number;
  upperArm: number;
  elbow: number;
  wrist: number;
  waist: number;
  hip: number;
  knee: number;
  ankle: number;
}

/** Field and side of each line, in the order the body is cut. */
function fields(l: RegionLines): Record<string, Field> {
  const far =
    (d: number): Field =>
    (x) =>
      Math.abs(x) - d;
  const over =
    (h: number): Field =>
    (_, y) =>
      y - h;
  const out = far(l.shoulder);
  const neck = plane(l.neck.point, l.neck.up);
  return {
    neck: (x, y, z) => Math.min(neck(x, y, z), (l.neck.half ?? 0.105) - Math.abs(x)),
    chin: plane(l.chin.point, l.chin.up),
    shoulder: (x, y, z) => Math.min(out(x, y, z), y - l.armpit),
    upperArm: far(l.upperArm),
    elbow: far(l.elbow),
    wrist: far(l.wrist),
    waist: over(l.waist),
    hip: over(l.hip),
    knee: over(l.knee),
    ankle: over(l.ankle),
  };
}

/** The head's own regions, by place in the space of the head bone. No garment ends between them. */
export interface HeadShape {
  /** The ears lie beyond this distance from the middle, between these heights and depths. */
  ear: { out: number; low: number; high: number; back: number; front: number };
  /** The hairline: a point over the forehead, one at the temple and one behind the ear (y, z). */
  hairline: readonly (readonly [number, number])[];
  /** The scalp ends at this height over the nape: below it a cap leaves the skin bare. */
  nape: number;
}

function headRegion(s: HeadShape, x: number, y: number, z: number): BodyRegion {
  const e = s.ear;
  if (Math.abs(x) > e.out && y > e.low && y < e.high && z > e.back && z < e.front) return 'ears';
  // The hairline as a broken line from the forehead down to the nape: hair lies behind it.
  const h = s.hairline;
  if (y < s.nape) return 'face';
  for (let i = 0; i + 1 < h.length; i++) {
    const [[y0, z0], [y1, z1]] = [h[i], h[i + 1]];
    if (y > y0 || y < y1) continue;
    const line = z0 + ((y0 - y) / (y0 - y1)) * (z1 - z0);
    return z < line ? 'hair' : 'face';
  }
  return y > h[0][0] ? 'hair' : 'face';
}

/** Cuts a body along its lines and gives each triangle one region; borders have two vertices. */
export function cutRegions(
  body: MeshData,
  rig: Rig,
  lines: RegionLines,
  head: HeadShape,
): MeshData {
  const f = fields(lines);
  let m = body;
  for (const field of Object.values(f)) m = cutAlong(m, field);
  const o = rig.index('Head') * 3;
  const at = rig.restModelT.subarray(o, o + 3);
  const regionOf = (x: number, y: number, z: number): BodyRegion => {
    const on = (name: string) => f[name](x, y, z) > 0;
    if (on('neck')) return on('chin') ? headRegion(head, x - at[0], y - at[1], z - at[2]) : 'neck';
    if (on('wrist')) return 'hands';
    if (on('elbow')) return 'forearms';
    if (on('upperArm')) return 'upperArms';
    if (on('shoulder')) return 'shoulders';
    if (on('waist')) return 'torso';
    if (on('hip')) return 'hips';
    if (on('knee')) return 'thighs';
    return on('ankle') ? 'shins' : 'feet';
  };
  const list: number[] = [];
  const region: number[] = [];
  const index: number[] = [];
  const made = new Map<string, number>();
  for (let t = 0; t < triangleCount(m); t++) {
    const v = [0, 1, 2].map((k) => m.index[t * 3 + k]);
    const mid = [0, 1, 2].map((k) => v.reduce((s, i) => s + m.position[i * 3 + k] / 3, 0));
    const r = BODY_REGIONS.indexOf(regionOf(mid[0], mid[1], mid[2]));
    for (const i of v) {
      const key = `${i},${r}`;
      let to = made.get(key);
      if (to === undefined) {
        made.set(key, (to = list.length));
        list.push(i);
        region.push(r);
      }
      index.push(to);
    }
  }
  return {
    ...pickVertices(m, list),
    region: Uint8Array.from(region),
    index: Uint32Array.from(index),
  };
}

/**
 * The test of "wholly beneath": rays from the skin outward, from the middle and near the corners
 * of every triangle, at both builds. Cloth within `reach` of a ray counts, from `inside` under
 * the skin on; `share` of the region's area must be covered.
 */
export const COVER = { reach: 0.1, inside: 0.012, share: 0.975 };

/** The share of each region's area that lies beneath a garment, the lesser of the two builds. */
export function coverage(body: MeshData, garment: MeshData): Record<BodyRegion, number> {
  const under = new Float64Array(BODY_REGIONS.length).fill(1);
  const of = weld(body.position).id;
  for (const build of [0, 1]) {
    const p = positionsAt(body, build);
    const n = smoothNormals(p, body.index, of);
    const cloth = new TriangleTree(positionsAt(garment, build), garment.index);
    const skin = new TriangleTree(p, body.index);
    const whole = new Float64Array(under.length);
    const hidden = new Float64Array(under.length);
    for (let t = 0; t < triangleCount(body); t++) {
      const v = [0, 1, 2].map((k) => body.index[t * 3 + k]);
      const area = areaOf(p, v[0], v[1], v[2]);
      const r = body.region![v[0]];
      whole[r] += area;
      for (const w of RAYS) {
        const o = skin.at(t, w);
        const d = [0, 1, 2].map((k) => v.reduce((s, i, c) => s + w[c] * n[i * 3 + k], 0));
        const l = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1;
        for (let k = 0; k < 3; k++) {
          d[k] /= l;
          o[k] -= COVER.inside * d[k];
        }
        if (cloth.ray(o, d, 0, COVER.reach + COVER.inside).length > 0)
          hidden[r] += area / RAYS.length;
      }
    }
    for (let r = 0; r < under.length; r++)
      under[r] = Math.min(under[r], whole[r] > 0 ? hidden[r] / whole[r] : 0);
  }
  return Object.fromEntries(BODY_REGIONS.map((r, i) => [r, under[i]])) as Record<
    BodyRegion,
    number
  >;
}

const RAYS: readonly [number, number, number][] = [
  [1 / 3, 1 / 3, 1 / 3],
  [0.8, 0.1, 0.1],
  [0.1, 0.8, 0.1],
  [0.1, 0.1, 0.8],
];

function areaOf(p: Float32Array, a: number, b: number, c: number): number {
  const u = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]);
  const v = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return Math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) / 2;
}

/** The regions a garment hides (`COVER`). */
export const coveredRegions = (share: Record<BodyRegion, number>): BodyRegion[] =>
  BODY_REGIONS.filter((r) => share[r] >= COVER.share);
