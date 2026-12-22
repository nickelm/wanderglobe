/**
 * Levels of detail of the skinned meshes (P-051), by meshoptimizer. A level keeps a choice of the
 * vertices it was made from, so weights, uvs and the heavy build need no work of their own.
 */
import { MeshoptSimplifier } from 'meshoptimizer';
import { BODY_REGIONS } from '../../src/game/items';
import { pickVertices, triangleCount, weld, withIndex } from './skinMesh';
import type { MeshData } from './skinMesh';

/** How much more a slip of the paint counts in a face. */
const FACE = 4;

export interface LevelSpec {
  /** Triangles to keep. */
  triangles: number;
  /** Allows uv seams and hard edges to go and drops small loose pieces: for far levels. */
  rough?: boolean;
}

export interface Level {
  mesh: MeshData;
  /** How far the surface moved, by the simplifier's own measure (m). */
  error: number;
}

/**
 * How much a change of these counts against a move of the surface. A step of 1 in uv is about 3 m
 * of cloth.
 */
const WEIGHTS = { normal: 0.4, uv: 1, build: 4 };

/** Joins vertices that agree in all they carry: the packs split many for no reason. */
export function joinSame(m: MeshData): MeshData {
  const at = new Map<string, number>();
  const { id } = weld(m.position);
  const to = Array.from(id, (p, i) => {
    const round = (a: Float32Array, size: number, step: number) =>
      Array.from(a.subarray(i * size, i * size + size), (v) => Math.round(v / step)).join();
    const key = [
      p,
      round(m.normal, 3, 0.04),
      round(m.uv, 2, 1 / 4096),
      m.region?.[i] ?? 0,
      m.joints.subarray(i * 4, i * 4 + 4).join(),
      round(m.weights, 4, 0.02),
    ].join('/');
    const first = at.get(key);
    if (first !== undefined) return first;
    at.set(key, i);
    return i;
  });
  const index: number[] = [];
  for (let t = 0; t < m.index.length; t += 3) {
    const [a, b, c] = [to[m.index[t]], to[m.index[t + 1]], to[m.index[t + 2]]];
    if (id[a] !== id[b] && id[b] !== id[c] && id[c] !== id[a]) index.push(a, b, c);
  }
  return withIndex(m, Uint32Array.from(index));
}

/** Simplifies a mesh to each level. The borders of regions stay closed, as seams of two vertices. */
export async function levelsOf(source: MeshData, specs: readonly LevelSpec[]): Promise<Level[]> {
  await MeshoptSimplifier.ready;
  const m = joinSame(source);
  const n = m.position.length / 3;
  const size = m.buildPosition ? 8 : 5;
  const attributes = new Float32Array(n * size);
  const face = BODY_REGIONS.indexOf('face');
  for (let i = 0; i < n; i++) {
    attributes.set(m.normal.subarray(i * 3, i * 3 + 3), i * size);
    // Mouth and eyes are painted: the face may slip less than the rest.
    const care = m.region?.[i] === face ? FACE : 1;
    for (let k = 0; k < 2; k++) attributes[i * size + 3 + k] = care * m.uv[i * 2 + k];
    if (m.buildPosition) attributes.set(m.buildPosition.subarray(i * 3, i * 3 + 3), i * size + 5);
  }
  const border = keptSeams(m);
  const reduce = (triangles: number, rough: boolean, seams: Uint8Array | null) =>
    MeshoptSimplifier.simplifyWithAttributes(
      m.index,
      m.position,
      3,
      attributes,
      size,
      [
        ...Array<number>(3).fill(rough ? WEIGHTS.normal / 2 : WEIGHTS.normal),
        ...Array<number>(2).fill(WEIGHTS.uv),
        ...(size === 8 ? Array<number>(3).fill(WEIGHTS.build) : []),
      ],
      seams,
      triangles * 3,
      1,
      rough ? ['ErrorAbsolute', 'Permissive', 'Prune'] : ['ErrorAbsolute', 'Permissive'],
    );
  return specs.map(({ triangles, rough = false }) => {
    if (triangleCount(m) <= triangles) return { mesh: m, error: 0 };
    let [index, error] = reduce(triangles, rough, border.uv);
    // Straps and buckles are mostly seams, where the careful way gets stuck.
    if (
      index.length > triangles * 3 * STUCK.triangles ||
      error > (rough ? STUCK.far : STUCK.near)
    ) {
      const [other, cost] = reduce(triangles, rough, border.region);
      if (cost < error || other.length < index.length * 0.8) [index, error] = [other, cost];
    }
    return { mesh: calmPaint(withIndex(m, Uint32Array.from(index)), stretchOf(m)), error };
  });
}

/** How far the paint moves along each edge of a triangle, at most, against the edge's length (1/m). */
function stretch(m: MeshData, t: number): number {
  let most = 0;
  for (let k = 0; k < 3; k++) {
    const a = m.index[t * 3 + k];
    const b = m.index[t * 3 + ((k + 1) % 3)];
    const gap = (v: Float32Array, size: number) => {
      let d = 0;
      for (let c = 0; c < size; c++) d += (v[a * size + c] - v[b * size + c]) ** 2;
      return Math.sqrt(d);
    };
    most = Math.max(most, gap(m.uv, 2) / Math.max(gap(m.position, 3), 1e-4));
  }
  return most;
}

/** What nine in ten triangles of a mesh stay below. */
function stretchOf(m: MeshData): number {
  const all = Float64Array.from({ length: triangleCount(m) }, (_, t) => stretch(m, t)).sort();
  return all[Math.floor(all.length * 0.9)];
}

/**
 * A triangle left between two painted pieces would show all the paint between them as streaks.
 * It takes the color of one of its corners instead.
 */
function calmPaint(m: MeshData, usual: number): MeshData {
  const list = Array.from({ length: m.position.length / 3 }, (_, i) => i);
  const uv = Array.from(m.uv);
  const index = Uint32Array.from(m.index);
  for (let t = 0; t < triangleCount(m); t++) {
    if (stretch(m, t) < usual * 2.5) continue;
    const from = m.index[t * 3];
    for (let k = 1; k < 3; k++) {
      index[t * 3 + k] = list.length;
      list.push(m.index[t * 3 + k]);
      uv.push(m.uv[from * 2], m.uv[from * 2 + 1]);
    }
  }
  const out = { ...pickVertices(m, list), uv: Float32Array.from(uv), index };
  return withIndex(out, index);
}

/** The way that keeps the uv seams is dropped past these: share of the triangles asked for, m. */
const STUCK = { triangles: 1.15, near: 0.02, far: 0.05 };

/**
 * The simplifier's marks of the seams that no level may open: those between two regions, or
 * those and the borders of the painted pieces.
 */
function keptSeams(m: MeshData): { region: Uint8Array | null; uv: Uint8Array } {
  const { id, count } = weld(m.position);
  const first = new Int32Array(count).fill(-1);
  const regions = new Uint8Array(count);
  const painted = new Uint8Array(count);
  id.forEach((p, i) => {
    const o = first[p];
    if (o < 0) {
      first[p] = i;
      return;
    }
    if (m.region && m.region[o] !== m.region[i]) regions[p] = painted[p] = 2;
    const du = Math.abs(m.uv[o * 2] - m.uv[i * 2]) + Math.abs(m.uv[o * 2 + 1] - m.uv[i * 2 + 1]);
    if (du > 0.002) painted[p] = 2;
  });
  return {
    region: m.region ? Uint8Array.from(id, (p) => regions[p]) : null,
    uv: Uint8Array.from(id, (p) => painted[p]),
  };
}
