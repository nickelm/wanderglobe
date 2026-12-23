/**
 * Lays garments, gloves, hoods and hair over a body (P-051): the other half of the fit, and the
 * tools a garment of our own needs. A garment is pushed out where the skin pierces it, by a
 * smooth amount, so that folds and hems keep their shape.
 */
import { smoothUnder, withShapes } from './fit';
import { placeGraph, smoothField, TriangleTree } from './fitGeometry';
import { positionsAt, smoothNormals, subMesh, weld } from './skinMesh';
import type { MeshData } from './skinMesh';

/** The skin's surface with smooth normals: heights over it, and what lies nearest. */
export class Skin {
  readonly tree: TriangleTree;
  private readonly normals: Float32Array;

  constructor(
    position: Float32Array,
    readonly index: Uint32Array,
  ) {
    this.tree = new TriangleTree(position, index);
    this.normals = smoothNormals(position, index, weld(position).id);
  }

  static of(m: MeshData, build: number): Skin {
    return new Skin(positionsAt(m, build), m.index);
  }

  /** The nearest skin to a point, its smooth normal, and the point's height over it (m). */
  over(x: number, y: number, z: number, reach = Infinity) {
    const near = this.tree.nearest(x, y, z, reach);
    if (near.triangle < 0) return null;
    const n = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const v = this.index[near.triangle * 3 + c] * 3;
      for (let k = 0; k < 3; k++) n[k] += near.weights[c] * this.normals[v + k];
    }
    const l = Math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) || 1;
    const d = [x - near.point[0], y - near.point[1], z - near.point[2]];
    const side = (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / l;
    return {
      ...near,
      normal: [n[0] / l, n[1] / l, n[2] / l] as [number, number, number],
      height: side < 0 ? -near.distance : near.distance,
    };
  }
}

/** How a garment is laid over a body. */
export interface LayOptions {
  /** The least air between skin and cloth (m). */
  margin?: number;
  /** Cloth deeper in the body than this is left where it is: it is hidden anyway (m). */
  deep?: number;
  /** The builds to solve: with 1 the result has a heavy build even where the garment had none. */
  builds?: readonly number[];
  rounds?: number;
  /** The vertices that must clear the skin; all of them where left out. */
  where?: (vertex: number) => boolean;
}

/**
 * Pushes a garment out of a body where the two pierce, at each build. Returns the garment, the
 * furthest it moved at each build, and how many skin points still show.
 */
export function layOver(
  garment: MeshData,
  body: MeshData,
  { margin = 0.002, deep = 0.035, builds = [0, 1], rounds = 4, where }: LayOptions = {},
): { mesh: MeshData; moved: number[]; pierced: number[] } {
  const places = weld(garment.position);
  const moved: number[] = [];
  const pierced: number[] = [];
  const shapes = builds.map((build) => {
    const m = { ...garment, position: positionsAt(garment, build) };
    const g = placeGraph(m, places);
    const skin = Skin.of(body, build);
    let way: Float64Array = new Float64Array(g.count * 3);
    const bound = new Float64Array(g.count).fill(Infinity);
    const rest = new Float64Array(g.count);
    for (let i = 0; i < g.count; i++) {
      const v = g.vertex[i] * 3;
      const s = skin.over(m.position[v], m.position[v + 1], m.position[v + 2])!;
      way.set(s.normal, i * 3);
      if (s.height > -deep && s.height < margin && (where?.(g.vertex[i]) ?? true))
        bound[i] = s.height - margin;
    }
    // Cloth and its lining move as one, by the larger need of the two.
    const layers = nearPlaces(m.position, g.vertex, THICK);
    way = unitVectors(blend(layers, way, 3, false));
    let position = m.position;
    let left = 0;
    let far = 0;
    for (let round = 0; round < rounds; round++) {
      const push = blend(
        layers,
        smoothUnder(g, bound, rest, () => false),
        1,
        true,
      );
      far = 0;
      position = m.position.map(
        (p, k) => p - push[g.of[(k / 3) | 0]] * way[g.of[(k / 3) | 0] * 3 + (k % 3)],
      );
      for (const a of push) far = Math.max(far, -a);
      // Skin that comes through the middle of a wide triangle of cloth.
      const cloth = new TriangleTree(position, garment.index);
      left = 0;
      for (const p of poking(skin, cloth, margin * 0.5)) {
        left++;
        for (let c = 0; c < 3; c++) {
          const i = g.of[garment.index[p.triangle * 3 + c]];
          if (where && !where(g.vertex[i])) continue;
          bound[i] = Math.min(bound[i], push[i] - p.depth - margin * 0.5);
        }
      }
      if (left === 0) break;
    }
    moved.push(far);
    pierced.push(left);
    return position;
  });
  return { mesh: withShapes(garment, shapes[0], shapes[1] ?? null, places.id), moved, pierced };
}

/** How far apart the two sides of a hem may lie (m). */
const THICK = 0.012;

/** For each place the places within a distance, itself included. */
function nearPlaces(position: Float32Array, vertex: Int32Array, reach: number): number[][] {
  const cells = new Map<string, number[]>();
  const cell = (i: number) =>
    [0, 1, 2].map((k) => Math.floor(position[vertex[i] * 3 + k] / reach)) as [
      number,
      number,
      number,
    ];
  for (let i = 0; i < vertex.length; i++) {
    const key = cell(i).join();
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  }
  return Array.from(vertex, (v, i) => {
    const [x, y, z] = cell(i);
    const out: number[] = [];
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++)
          for (const j of cells.get(`${x + a},${y + b},${z + c}`) ?? []) {
            let d = 0;
            for (let k = 0; k < 3; k++)
              d += (position[v * 3 + k] - position[vertex[j] * 3 + k]) ** 2;
            if (d <= reach * reach) out.push(j);
          }
    return out;
  });
}

/** The mean of a field over the near places, or first its least value and then the mean. */
function blend(near: number[][], field: Float64Array, size: number, least: boolean): Float64Array {
  const from = least
    ? field.map((_, i) => near[i].reduce((m, j) => Math.min(m, field[j]), 0))
    : field;
  const out = new Float64Array(field.length);
  near.forEach((list, i) => {
    for (const j of list)
      for (let k = 0; k < size; k++) out[i * size + k] += from[j * size + k] / list.length;
  });
  return out;
}

function unitVectors(v: Float64Array): Float64Array {
  for (let i = 0; i < v.length; i += 3) {
    const l = Math.sqrt(v[i] ** 2 + v[i + 1] ** 2 + v[i + 2] ** 2) || 1;
    for (let k = 0; k < 3; k++) v[i + k] /= l;
  }
  return v;
}

/**
 * Moves hair or a beard from the head it was made for to another: scaled as the heads are, and
 * then held as high over the new scalp as it was over the old. Both heads and the hair stand in
 * the space of their head bone.
 */
export function moveHair(hair: MeshData, from: MeshData, to: MeshData): MeshData {
  const [a, b] = [headBox(from), headBox(to)];
  const scaled = hair.position.map((v, i) => {
    const k = i % 3;
    return b.mid[k] + ((v - a.mid[k]) * b.size[k]) / a.size[k];
  });
  const g = placeGraph(hair, weld(hair.position));
  const [old, now] = [Skin.of(from, 0), Skin.of(to, 0)];
  let shift: Float64Array = new Float64Array(g.count * 3);
  for (let i = 0; i < g.count; i++) {
    const v = g.vertex[i] * 3;
    const was = old.over(hair.position[v], hair.position[v + 1], hair.position[v + 2])!.height;
    const is = now.over(scaled[v], scaled[v + 1], scaled[v + 2])!;
    // Strands that hang free follow the scale alone.
    const near = Math.max(0, Math.min(1, (0.05 - was) / 0.03));
    for (let k = 0; k < 3; k++) shift[i * 3 + k] = near * (was - is.height) * is.normal[k];
  }
  shift = smoothField(g, shift, 3, 3);
  const p = scaled.map((v, i) => v + shift[g.of[(i / 3) | 0] * 3 + (i % 3)]);
  return withShapes(hair, p, null, g.of);
}

/** The middle and the size of a head above the mouth, the ears left out. */
function headBox(m: MeshData): { mid: number[]; size: number[] } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const p = m.position;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] < 0.12) continue;
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[i + k]);
      hi[k] = Math.max(hi[k], p[i + k]);
    }
  }
  return { mid: lo.map((v, k) => (v + hi[k]) / 2), size: lo.map((v, k) => hi[k] - v) };
}

/** Where skin stands out of cloth that lies along it: the cloth's triangle, and how far. */
function poking(skin: Skin, cloth: TriangleTree, margin: number) {
  const out: { triangle: number; depth: number }[] = [];
  const p = skin.tree.position;
  const seen = new Set<string>();
  for (const v of skin.index) {
    const key = `${p[v * 3]},${p[v * 3 + 1]},${p[v * 3 + 2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [x, y, z] = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
    const near = cloth.nearest(x, y, z, 0.015);
    if (near.triangle < 0 || Math.min(...near.weights) <= 0) continue;
    const n = cloth.normal(near.triangle);
    const s = skin.over(x, y, z)!;
    if (n[0] * s.normal[0] + n[1] * s.normal[1] + n[2] * s.normal[2] < 0.5) continue;
    const depth =
      n[0] * (x - near.point[0]) + n[1] * (y - near.point[1]) + n[2] * (z - near.point[2]);
    if (depth > -margin) out.push({ triangle: near.triangle, depth });
  }
  return out;
}

/**
 * Copies bone weights to a mesh from the nearest points of a body, both in the canonical bind
 * pose: the shares of the triangle's three corners blend their weights, and the four heaviest
 * bones stay. For garments cut out of thin air; one made from the body's own triangles
 * (`growRegion`) keeps its weights.
 */
export function copyWeights(m: MeshData, body: MeshData): MeshData {
  const tree = new TriangleTree(body.position, body.index);
  const n = m.position.length / 3;
  const joints = new Uint8Array(n * 4);
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const near = tree.nearest(m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]);
    const sum = new Map<number, number>();
    for (let c = 0; c < 3; c++) {
      const v = body.index[near.triangle * 3 + c] * 4;
      for (let k = 0; k < 4; k++)
        if (body.weights[v + k] > 0)
          sum.set(
            body.joints[v + k],
            (sum.get(body.joints[v + k]) ?? 0) + near.weights[c] * body.weights[v + k],
          );
    }
    const top = [...sum].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    const total = top.reduce((s, [, w]) => s + w, 0);
    top.forEach(([b, w], k) => {
      joints[i * 4 + k] = b;
      weights[i * 4 + k] = w / total;
    });
  }
  return { ...m, joints, weights };
}

/**
 * A piece of the body pushed outward: the start of a garment that bends with every clip. `keep`
 * picks triangles of the body (by `region`, say); `height` gives the distance from the skin (m)
 * at a point of the regular build, the same for the heavy one. Weights, uvs and the heavy build
 * are the body's.
 */
export function growRegion(
  body: MeshData,
  keep: (triangle: number) => boolean,
  height: (x: number, y: number, z: number) => number,
): MeshData {
  const of = weld(body.position).id;
  const shape = (build: number) => {
    const p = positionsAt(body, build);
    const n = smoothNormals(p, body.index, of);
    for (let i = 0; i < p.length; i += 3) {
      const h = height(body.position[i], body.position[i + 1], body.position[i + 2]);
      for (let k = 0; k < 3; k++) p[i + k] += h * n[i + k];
    }
    return p;
  };
  const grown = withShapes(body, shape(0), body.buildPosition ? shape(1) : null, of);
  delete grown.region;
  return subMesh(grown, keep);
}
