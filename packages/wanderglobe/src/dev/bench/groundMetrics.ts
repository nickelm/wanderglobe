/**
 * The ground detail's two progress metrics (P-022, D-116, WP-2.29), measured along a benchmark
 * path by the headless runner (tools/terrainBench.preview.ts):
 *
 * - **Largest flat pane.** The drawn terrain's triangles within PANE_RADIUS (20 m) of the
 *   walker's feet; a pane grows from a seed triangle across shared edges to every triangle whose
 *   normal lies within PANE_ANGLE (2°) of the seed's, and its area is the part of those
 *   triangles inside the disk, measured on the ground's tangent plane. The metric is the largest
 *   pane over all seeds. Exempt triangles neither seed nor join a pane: roads (the paved
 *   clearings of the infrastructure, which the trees keep out of) and, since WP-2.30, fields
 *   (the ground cover's field cells inside a field, `GroundCoverLayer.fieldAt`, D-135); a
 *   field's verge is not exempt. Settlements and pads are not exempt yet.
 *   Target on soft ground: under 4 m².
 * - **Passing rate.** Distinct objects whose foot passes within PASS_RADIUS (5 m) of the walker
 *   along the path, per meter walked: ground cover but grass and flowers, at least
 *   PASS_MIN_HEIGHT (0.2 m) tall, and every tree (since WP-2.50 the trees inside a stand draw
 *   their trunks near the eye as well). Buildings and the large props are not counted. Targets: one
 *   per 3 m on soft ground, one per 10 m on rock and in deserts.
 *
 * The triangles are those of the finest terrain mesh drawn under the walker: the tile lattice of
 * its level (TILE_SEGMENTS quads a tile, split along the same diagonal as `buildTileIndex`), with
 * heights from the one height function as the scene shows it. The pure parts (`largestFlatPane`,
 * `PassingCounter`) are tested in tests/groundMetrics.test.ts.
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import { DEG } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { TILE_SEGMENTS } from '../../render/common/terrain/quadtree';
import type { WorldScene } from '../../render/world/worldScene';
import { localFrame } from '../../world/edits/frame';
import { CANOPY_THRESHOLD } from '../../world/canopy';
import type { CoverKind } from '../../world/groundCover';
import { round } from './benchStats';

/** The disk around the walker the flat pane is measured in (m). */
export const PANE_RADIUS = 20;
/** Triangles whose normals lie within this of the seed's belong to its pane (rad). */
export const PANE_ANGLE = 2 * DEG;
/** The disk is sampled on a square grid of this step (m). */
export const PANE_SAMPLE = 0.25;
/** Objects whose foot comes this close to the walker pass it (m). */
export const PASS_RADIUS = 5;
/** Objects shorter than this do not count as passing (m). */
export const PASS_MIN_HEIGHT = 0.2;
/** Cover kinds that are grass or flowers: they do not count as passing objects. */
export const PASS_EXCLUDED: ReadonlySet<CoverKind> = new Set<CoverKind>([
  'cover-tuft',
  'cover-tuft-dry',
  'cover-tussock',
  'cover-flowers-cream',
  'cover-flowers-yellow',
  'cover-flowers-violet',
]);

/** Triangles of the ground around the walker. */
export interface GroundPatch {
  /** Unit normal per triangle (xyz). */
  normals: Float64Array;
  /** Per triangle and edge: the triangle across it, or −1. */
  neighbors: Int32Array;
  /** Per triangle: its area inside the disk (m²). */
  inside: Float64Array;
  /** Per triangle: 1 if exempt (a road). */
  exempt: Uint8Array;
}

export interface PaneResult {
  /** The largest pane's area inside the disk (m²). */
  area: number;
  /** Its triangles. */
  faces: number;
  /** Triangles that reach into the disk, and the mean area of their share in it (m²). */
  facesInDisk: number;
  meanFace: number;
  /** The disk's area that is exempt (m²). */
  exemptArea: number;
}

/** The largest flat pane of a patch: see the module's header. */
export function largestFlatPane(p: GroundPatch, maxAngle = PANE_ANGLE): PaneResult {
  const n = p.inside.length;
  const cos = Math.cos(maxAngle);
  const mark = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  let best = 0;
  let bestFaces = 0;
  let inDisk = 0;
  let diskArea = 0;
  let exemptArea = 0;
  for (let f = 0; f < n; f++) {
    if (p.inside[f]! <= 0) continue;
    if (p.exempt[f]) {
      exemptArea += p.inside[f]!;
      continue;
    }
    inDisk++;
    diskArea += p.inside[f]!;
  }
  for (let s = 0; s < n; s++) {
    if (p.inside[s]! <= 0 || p.exempt[s]) continue;
    const sx = p.normals[s * 3]!;
    const sy = p.normals[s * 3 + 1]!;
    const sz = p.normals[s * 3 + 2]!;
    let area = 0;
    let faces = 0;
    mark[s] = s;
    stack.push(s);
    while (stack.length) {
      const f = stack.pop()!;
      area += p.inside[f]!;
      faces++;
      for (let e = 0; e < 3; e++) {
        const g = p.neighbors[f * 3 + e]!;
        if (g < 0 || mark[g] === s || p.inside[g]! <= 0 || p.exempt[g]) continue;
        const d = sx * p.normals[g * 3]! + sy * p.normals[g * 3 + 1]! + sz * p.normals[g * 3 + 2]!;
        if (d < cos) continue;
        mark[g] = s;
        stack.push(g);
      }
    }
    if (area > best) {
      best = area;
      bestFaces = faces;
    }
  }
  return {
    area: best,
    faces: bestFaces,
    facesInDisk: inDisk,
    meanFace: inDisk ? diskArea / inDisk : 0,
    exemptArea,
  };
}

export interface LatticeOptions {
  radius: number;
  /** The quadtree level whose tile lattice is drawn under the walker. */
  level: number;
  /** The ground's height at a unit direction (m above the sea, as drawn), or null if unknown. */
  height: (d: Readonly<Vec3d>) => number | null;
  /** Whether the ground at a unit direction is exempt (a road or a field). */
  exempt?: (d: Readonly<Vec3d>) => boolean;
  paneRadius?: number;
  sample?: number;
}

/**
 * The triangles of a level's tile lattice around `spot` (a unit direction) that reach into the
 * disk of `paneRadius`, as a patch for `largestFlatPane`; null if a height is unknown. The
 * lattice is the cube face's: TILE_SEGMENTS << level quads along each side, each split from
 * (i, j) to (i + 1, j + 1). The disk is clipped at the cube face's edge.
 */
export function latticePatch(spot: Readonly<Vec3d>, o: LatticeOptions): GroundPatch | null {
  const R = o.radius;
  const paneRadius = o.paneRadius ?? PANE_RADIUS;
  const step = o.sample ?? PANE_SAMPLE;
  const uv: CubeFaceUv = directionToCubeFace(spot);
  const face = uv.face as CubeFace;
  const N = TILE_SEGMENTS * 2 ** o.level;
  // A quad is about a quarter of the face's arc over N; the warp stretches it by at most 1.4.
  const quad = ((Math.PI / 2) * R) / N;
  const k = Math.ceil((1.5 * paneRadius) / quad) + 1;
  const ci = Math.min(N - 1, Math.floor(uv.u * N));
  const cj = Math.min(N - 1, Math.floor(uv.v * N));
  const i0 = Math.max(0, ci - k);
  const j0 = Math.max(0, cj - k);
  const i1 = Math.min(N - 1, ci + k);
  const j1 = Math.min(N - 1, cj + k);
  const w = i1 - i0 + 1;
  const h = j1 - j0 + 1;
  // Vertices (w + 1) × (h + 1), planet-centered.
  const vw = w + 1;
  const pos = new Float64Array(vw * (h + 1) * 3);
  const d = new Vec3d();
  for (let j = 0; j <= h; j++) {
    for (let i = 0; i <= w; i++) {
      cubeFaceUvToDirection(face, (i0 + i) / N, (j0 + j) / N, d);
      const g = o.height(d);
      if (g === null) return null;
      const r = R + Math.max(0, g);
      const v = (j * vw + i) * 3;
      pos[v] = d.x * r;
      pos[v + 1] = d.y * r;
      pos[v + 2] = d.z * r;
    }
  }
  // Triangles: 2 per quad; 0 = (a, b, c), 1 = (a, c, d), a = (i, j), c = (i + 1, j + 1).
  const tris = w * h * 2;
  const normals = new Float64Array(tris * 3);
  const neighbors = new Int32Array(tris * 3).fill(-1);
  const inside = new Float64Array(tris);
  const exempt = new Uint8Array(tris);
  const tri = (i: number, j: number, t: number) => (j * w + i) * 2 + t;
  const a = new Vec3d();
  const b = new Vec3d();
  const c = new Vec3d();
  const at = (i: number, j: number, out: Vec3d) => {
    const v = (j * vw + i) * 3;
    return out.set(pos[v]!, pos[v + 1]!, pos[v + 2]!);
  };
  const e1 = new Vec3d();
  const e2 = new Vec3d();
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      for (let t = 0; t < 2; t++) {
        at(i, j, a);
        if (t === 0) {
          at(i + 1, j, b);
          at(i + 1, j + 1, c);
        } else {
          at(i + 1, j + 1, b);
          at(i, j + 1, c);
        }
        e1.copy(b).sub(a);
        e2.copy(c).sub(a);
        const nrm = e1.cross(e2).normalize();
        // Outward, whatever the face's handedness.
        if (nrm.dot(a) < 0) nrm.scale(-1);
        const f = tri(i, j, t);
        normals[f * 3] = nrm.x;
        normals[f * 3 + 1] = nrm.y;
        normals[f * 3 + 2] = nrm.z;
        // Neighbors: t = 0 across a–b (below), b–c (right), c–a (its pair);
        // t = 1 across a–c (its pair), c–d (above), d–a (left).
        if (t === 0) {
          neighbors[f * 3] = j > 0 ? tri(i, j - 1, 1) : -1;
          neighbors[f * 3 + 1] = i + 1 < w ? tri(i + 1, j, 1) : -1;
          neighbors[f * 3 + 2] = tri(i, j, 1);
        } else {
          neighbors[f * 3] = tri(i, j, 0);
          neighbors[f * 3 + 1] = j + 1 < h ? tri(i, j + 1, 0) : -1;
          neighbors[f * 3 + 2] = i > 0 ? tri(i - 1, j, 0) : -1;
        }
        if (o.exempt) {
          const cen = a.add(b).add(c).normalize();
          exempt[f] = o.exempt(cen) ? 1 : 0;
        }
      }
    }
  }
  // The disk, sampled on the tangent plane at the walker's spot.
  const { east, north } = localFrame(spot);
  const q = new Vec3d();
  const quv: CubeFaceUv = { face, u: 0, v: 0 };
  const cell = step * step;
  const m = Math.floor(paneRadius / step);
  for (let y = -m; y <= m; y++) {
    for (let x = -m; x <= m; x++) {
      const px = (x + 0.5) * step;
      const py = (y + 0.5) * step;
      if (px * px + py * py > paneRadius * paneRadius) continue;
      q.copy(spot)
        .addScaled(east, px / R)
        .addScaled(north, py / R)
        .normalize();
      directionToCubeFace(q, quv);
      if (quv.face !== face) continue;
      const fu = quv.u * N - i0;
      const fv = quv.v * N - j0;
      const i = Math.floor(fu);
      const j = Math.floor(fv);
      if (i < 0 || j < 0 || i >= w || j >= h) continue;
      inside[tri(i, j, fu - i >= fv - j ? 0 : 1)]! += cell;
    }
  }
  return { normals, neighbors, inside, exempt };
}

/**
 * Counts distinct objects passing within `radius` of a walker along a path, by the kind of
 * ground the walker was on when each first came that close.
 */
export class PassingCounter {
  private readonly seen = new Set<string>();
  private readonly meters = new Map<string, number>();
  private readonly objects = new Map<string, number>();
  private readonly kinds = new Map<string, number>();
  private readonly others = new Map<string, number>();
  private readonly spot = new Vec3d();

  constructor(
    readonly planetRadius: number,
    readonly radius = PASS_RADIUS,
  ) {}

  /**
   * The walker at unit direction `spot`, `walked` m along the path since the last sample, on
   * ground of class `ground`; `near` lists the objects around it (any reach; those farther than
   * the radius along the ground are left for a later sample). Objects with `counts` false (grass,
   * flowers, crown-only trees) are tallied by kind but do not count as passing.
   */
  sample(
    spot: Readonly<Vec3d>,
    walked: number,
    ground: string,
    near: Iterable<{ id: string; kind: string; at: Readonly<Vec3d>; counts?: boolean }>,
  ): void {
    this.spot.copy(spot).normalize();
    this.meters.set(ground, (this.meters.get(ground) ?? 0) + walked);
    for (const o of near) {
      if (this.seen.has(o.id)) continue;
      const r = o.at.length();
      const along = Math.acos(Math.min(1, o.at.dot(this.spot) / r)) * this.planetRadius;
      if (along > this.radius) continue;
      this.seen.add(o.id);
      if (o.counts === false) {
        this.others.set(o.kind, (this.others.get(o.kind) ?? 0) + 1);
        continue;
      }
      this.objects.set(ground, (this.objects.get(ground) ?? 0) + 1);
      this.kinds.set(o.kind, (this.kinds.get(o.kind) ?? 0) + 1);
    }
  }

  /** Objects per meter and meters per object, in all and by ground class; counts by kind. */
  summary() {
    const rate = (objects: number, meters: number) => ({
      meters: round(meters, 1),
      objects,
      perMeter: meters > 0 ? round(objects / meters, 4) : 0,
      metersPerObject: objects > 0 ? round(meters / objects, 2) : null,
    });
    let m = 0;
    let n = 0;
    const byGround: Record<string, ReturnType<typeof rate>> = {};
    for (const [g, meters] of this.meters) {
      const objects = this.objects.get(g) ?? 0;
      byGround[g] = rate(objects, meters);
      m += meters;
      n += objects;
    }
    return {
      ...rate(n, m),
      byGround,
      byKind: Object.fromEntries([...this.kinds].sort((a, b) => b[1] - a[1])),
      /** What passed but does not count: grass, flowers, short items, crown-only trees. */
      notCounted: Object.fromEntries([...this.others].sort((a, b) => b[1] - a[1])),
    };
  }
}

/** The finest drawn terrain level whose tile holds `spot`, or null. */
export function drawnLevelAt(scene: WorldScene, spot: Readonly<Vec3d>): number | null {
  const uv = directionToCubeFace(spot);
  let best: number | null = null;
  for (const key of scene.terrain.drawnKeys()) {
    const [face, level, x, y] = key.split('/').map(Number) as [number, number, number, number];
    if (face !== uv.face) continue;
    const s = 2 ** level;
    if (Math.min(s - 1, Math.floor(uv.u * s)) !== x || Math.min(s - 1, Math.floor(uv.v * s)) !== y)
      continue;
    if (best === null || level > best) best = level;
  }
  return best;
}

/**
 * What the walker stands on, for the metrics' split: road and field (both exempt), forest, or
 * open. `road` and `field` say whether a unit direction is either.
 */
export function groundClass(
  scene: WorldScene,
  spot: Readonly<Vec3d>,
  road?: (d: Readonly<Vec3d>) => boolean,
  forestThreshold = CANOPY_THRESHOLD,
  field?: (d: Readonly<Vec3d>) => boolean,
): 'road' | 'field' | 'forest' | 'open' | 'water' | 'unknown' {
  if (road?.(spot)) return 'road';
  if (field?.(spot)) return 'field';
  const g = scene.terrain.groundAt(spot);
  if (!g) return 'unknown';
  if (g.water) return 'water';
  return g.forest >= forestThreshold ? 'forest' : 'open';
}

/** The objects around `spot` within `reach` m, each marked whether it counts as passing (see the header). */
export function passingObjectsNear(
  scene: WorldScene,
  spot: Readonly<Vec3d>,
  reach: number,
  planetRadius: number,
): { id: string; kind: string; at: Vec3d; counts: boolean }[] {
  const out: { id: string; kind: string; at: Vec3d; counts: boolean }[] = [];
  const ground = scene.terrain.displaySurfaceAt(spot, false) ?? 0;
  const point = spot
    .clone()
    .normalize()
    .scale(planetRadius + ground);
  scene.groundCover.forEachItemNear(point, reach, (id, kind, base, height) => {
    const counts = !PASS_EXCLUDED.has(kind as CoverKind) && height >= PASS_MIN_HEIGHT;
    out.push({ id, kind, at: base.clone(), counts });
  });
  scene.forest.forEachTreeNear(point, reach, (id, key, foot) => {
    out.push({ id, kind: key, at: foot.clone(), counts: true });
  });
  return out;
}

/**
 * The finest drawn terrain level at each of `spots` (null where none is drawn): one pass over
 * the drawn tiles for many points, for the CDLOD appearance factor (P-039, section 4; WP-2.61).
 */
export function drawnLevelsAt(
  scene: WorldScene,
  spots: readonly Readonly<Vec3d>[],
): (number | null)[] {
  const uvs = spots.map((s) => directionToCubeFace(s));
  const best: (number | null)[] = spots.map(() => null);
  for (const key of scene.terrain.drawnKeys()) {
    const [face, level, x, y] = key.split('/').map(Number) as [number, number, number, number];
    const s = 2 ** level;
    for (let k = 0; k < uvs.length; k++) {
      const uv = uvs[k]!;
      if (uv.face !== face) continue;
      if (
        Math.min(s - 1, Math.floor(uv.u * s)) !== x ||
        Math.min(s - 1, Math.floor(uv.v * s)) !== y
      )
        continue;
      if (best[k] === null || level > best[k]!) best[k] = level;
    }
  }
  return best;
}
