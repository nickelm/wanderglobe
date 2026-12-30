/**
 * One mesh a level from a character's pieces (P-051), so that a dressed and armed character is one
 * draw. Triangles of the body under a garment are left out, and with them the vertices nothing
 * uses; the build and the face are worked into the bind pose; rigid parts are bound whole to one
 * palette entry. Plain arrays: it runs in the worker, and in a tool or a test as it is.
 */
import { deformFace, fitToHead } from '../../game/character/face';
import type { LibraryMesh, MeshLibrary } from './library';
import { STRING_MIDDLE } from './bow';
import { SWING_ENTRIES, swingShare } from './cloak';
import { LEVELS } from './plan';
import { enlarge } from './large';
import type { BuiltCharacter, BuiltLevel, MeshPiece, MeshPlan } from './plan';

interface Part {
  piece: MeshPiece;
  mesh: LibraryMesh;
  /** The new number of each vertex, −1 for one left out. */
  map: Int32Array;
  vertices: number;
  triangles: number;
}

const seen = (p: MeshPiece, m: LibraryMesh, triangle: number): boolean =>
  !m.region || p.hide === 0 || ((p.hide >> m.region[triangle]) & 1) === 0;

/** The triangles of a piece that are drawn, in the merged mesh's order. */
export function shownTriangles(p: MeshPiece, m: LibraryMesh): number[] {
  const out: number[] = [];
  for (let t = 0; t * 3 < m.index.length; t++) if (seen(p, m, t)) out.push(t);
  return out;
}

export function buildCharacter(plan: MeshPlan, library: MeshLibrary): BuiltCharacter {
  const t0 = performance.now();
  const levels: BuiltLevel[] = [];
  for (let l = 0; l < LEVELS; l++) levels.push(buildLevel(plan, library, l));
  return { key: plan.key, levels, ms: performance.now() - t0 };
}

export function buildLevel(plan: MeshPlan, library: MeshLibrary, level: number): BuiltLevel {
  const parts: Part[] = [];
  let vertices = 0;
  let triangles = 0;
  for (const piece of plan.pieces) {
    const mesh = library.get(piece.mesh, level);
    if (!mesh) throw new Error(`The character files have no mesh ${piece.mesh}`);
    const part = {
      piece,
      mesh,
      map: new Int32Array(mesh.vertices).fill(-1),
      vertices: 0,
      triangles: 0,
    };
    for (let t = 0; t * 3 < mesh.index.length; t++) {
      if (!seen(piece, mesh, t)) continue;
      part.triangles++;
      for (let k = t * 3; k < t * 3 + 3; k++)
        if (part.map[mesh.index[k]] < 0) part.map[mesh.index[k]] = part.vertices++;
    }
    parts.push(part);
    vertices += part.vertices;
    triangles += part.triangles;
  }
  const out: BuiltLevel = {
    position: new Float32Array(vertices * 3),
    normal: new Int8Array(vertices * 4),
    uv: new Float32Array(vertices * 2),
    joints: new Uint8Array(vertices * 4),
    weights: new Uint8Array(vertices * 4),
    piece: new Uint8Array(vertices * 4),
    index: vertices > 65535 ? new Uint32Array(triangles * 3) : new Uint16Array(triangles * 3),
  };
  const normal = new Float32Array(vertices * 3);
  let base = 0;
  let at = 0;
  parts.forEach(({ piece, mesh, map, vertices: count }, row) => {
    const { build } = mesh;
    const heavy = build ? piece.build : 0;
    const m = piece.rigid?.matrix;
    const { entry = 0, middle = entry, large } = piece.rigid ?? {};
    for (let i = 0; i < mesh.vertices; i++) {
      if (map[i] < 0) continue;
      const v = base + map[i];
      let x = mesh.position[i * 3];
      let y = mesh.position[i * 3 + 1];
      let z = mesh.position[i * 3 + 2];
      let nx = mesh.normal[i * 3];
      let ny = mesh.normal[i * 3 + 1];
      let nz = mesh.normal[i * 3 + 2];
      if (build && heavy !== 0) {
        x += heavy * build.position[i * 3];
        y += heavy * build.position[i * 3 + 1];
        z += heavy * build.position[i * 3 + 2];
        nx += heavy * build.normal[i * 3];
        ny += heavy * build.normal[i * 3 + 1];
        nz += heavy * build.normal[i * 3 + 2];
      }
      if (m) {
        // Turned and moved, and the normal takes the same turn; growing hardly changes it.
        [x, y, z] = [
          m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14],
        ];
        [nx, ny, nz] = [
          m[0] * nx + m[4] * ny + m[8] * nz,
          m[1] * nx + m[5] * ny + m[9] * nz,
          m[2] * nx + m[6] * ny + m[10] * nz,
        ];
        if (large) {
          [point[0], point[1], point[2]] = [x, y, z];
          enlarge(large, point);
          [x, y, z] = point;
        }
      }
      out.position[v * 3] = x;
      out.position[v * 3 + 1] = y;
      out.position[v * 3 + 2] = z;
      normal[v * 3] = nx;
      normal[v * 3 + 1] = ny;
      normal[v * 3 + 2] = nz;
      out.uv[v * 2] = mesh.uv[i * 2];
      out.uv[v * 2 + 1] = mesh.uv[i * 2 + 1];
      const own = Math.abs(mesh.position[i * 3 + 1]) < STRING_MIDDLE ? middle : entry;
      for (let k = 0; k < 4; k++) {
        out.joints[v * 4 + k] = piece.rigid ? (k === 0 ? own : 0) : mesh.joints![i * 4 + k];
        out.weights[v * 4 + k] = piece.rigid ? (k === 0 ? 255 : 0) : mesh.weights![i * 4 + k];
      }
      if (piece.swing !== undefined) hangOn(piece.swing, mesh, i, out, v * 4);
      out.piece[v * 4] = row;
      out.piece[v * 4 + 1] = mesh.ring?.[i] ?? 0;
      out.piece[v * 4 + 2] = piece.rigid ? 255 : mesh.edge[i];
      out.piece[v * 4 + 3] = piece.rank;
    }
    for (let t = 0; t * 3 < mesh.index.length; t++)
      if (seen(piece, mesh, t))
        for (let k = t * 3; k < t * 3 + 3; k++) out.index[at++] = base + map[mesh.index[k]];
    // What is in a hand lies about the origin, which is no place on a head.
    if (!piece.rigid) {
      const own = [out.position, normal].map((a) => a.subarray(base * 3, (base + count) * 3));
      if (piece.fit) fitToHead(own[0], own[1], plan.frame, piece.fit);
      deformFace(own[0], own[1], plan.frame, plan.face);
    }
    base += count;
  });
  for (let v = 0; v < vertices; v++) {
    const [x, y, z] = [normal[v * 3], normal[v * 3 + 1], normal[v * 3 + 2]];
    const k = 127 / (Math.sqrt(x * x + y * y + z * z) || 1);
    out.normal[v * 4] = Math.round(x * k);
    out.normal[v * 4 + 1] = Math.round(y * k);
    out.normal[v * 4 + 2] = Math.round(z * k);
  }
  return out;
}

const point: [number, number, number] = [0, 0, 0];
const share = new Array<number>(SWING_ENTRIES).fill(0);
const kept = new Float64Array(256);

/** Gives a cloak's vertex to the entries it swings on, by its place in the bind pose. */
function hangOn(entry: number, m: LibraryMesh, i: number, out: BuiltLevel, o: number): void {
  const swung = swingShare(m.position[i * 3], m.position[i * 3 + 1], share);
  if (swung === 0) return;
  kept.fill(0);
  for (let k = i * 4; k < i * 4 + 4; k++) kept[m.joints![k]] += ((1 - swung) * m.weights![k]) / 255;
  for (let k = 0; k < SWING_ENTRIES; k++) kept[entry + k] = share[k];
  // The four that count for most, as bytes that sum to 255.
  let left = 255;
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    let best = 0;
    for (let b = 1; b < kept.length; b++) if (kept[b] > kept[best]) best = b;
    out.joints[o + k] = best;
    top[k] = kept[best];
    sum += top[k];
    kept[best] = 0;
  }
  for (let k = 3; k > 0; k--) {
    const w = Math.round((255 * top[k]) / sum);
    out.weights[o + k] = w;
    left -= w;
  }
  out.weights[o] = left;
}
const top = [0, 0, 0, 0];

/** The buffers of a built character, for handing over to another thread. */
export function buffersOf(b: BuiltCharacter): ArrayBuffer[] {
  return b.levels.flatMap((l) =>
    Object.values(l).map((a) => (a as Uint8Array).buffer as ArrayBuffer),
  );
}
