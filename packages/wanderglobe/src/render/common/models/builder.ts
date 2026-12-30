/**
 * The procedural model builder (visual-style, Procedural Model Builders): a spec
 * (spec.ts) → a non-indexed, flat-shaded triangle list with a
 * linear vertex color, baked per-vertex ambient occlusion and emissive anchors.
 * Pure TypeScript and deterministic: the same spec gives the same bytes. three.js
 * wraps the result in threeModel.ts.
 *
 * - **Faces.** Every primitive emits triangles together with a point inside its
 *   solid; a triangle whose normal faces that point is flipped, so every face points
 *   outward whatever order a primitive lists its corners in. Degenerate triangles
 *   (a loft collapsing to its nose tip) are dropped.
 * - **Color.** A group's color, or for `patch` groups the spec's scheme: a smooth
 *   value-noise pattern over face centers, feature size `scheme.patch`, symmetric
 *   across the centerline so both sides match, picks one of the scheme's colors per
 *   face, and down-facing faces take its underside color. Faces stay single-colored
 *   (no gradients within a face).
 * - **Ambient occlusion.** Per vertex: eight rays in a cone about the face normal,
 *   up to a quarter of the model's radius; each ray that hits another face darkens
 *   the vertex. Models standing on the ground (`ground`, default for buildings,
 *   trees and ground cover) also darken toward y = 0: over the lowest 2.5 m, and
 *   ground cover over most of its own height.
 * - **Rotors.** Each rotor builds a hub (a six-sided drum along its axis) and flat
 *   plank blades at azimuth 0, which the static model includes and counts in its
 *   budget, and a translucent disc for an animated view (`buildRotors`): a faceted
 *   fan in bands of falling opacity with a faint tip ring and a thin rim that shows
 *   edge on, one alpha per face, never a gradient. The disc is outside the budget.
 */
import { EMISSIVE_COLORS, hexToLinear, MODEL_COLORS, SCHEMES } from './palettes';
import type { PatchScheme } from './palettes';
import { MODEL_BUDGETS } from './spec';
import { faceUv, materialOfColor } from './materials';
import type {
  AnimChannel,
  ModelClass,
  ModelSpec,
  PartSpec,
  RotorSpec,
  Station,
  Vec3,
} from './spec';

export interface Emissive {
  kind: string;
  position: Vec3;
  /** Linear rgb. */
  color: Vec3;
}

export interface BuiltModel {
  id: string;
  name: string;
  class: ModelClass;
  triangles: number;
  /** Three vertices per triangle, xyz. */
  position: Float32Array;
  /** Face normal at each vertex. */
  normal: Float32Array;
  /** Linear rgb at each vertex (constant over a face). */
  color: Float32Array;
  /** Ambient occlusion 0..1 at each vertex. */
  ao: Float32Array;
  /**
   * The soft forms (WP-2.55b, D-379): per vertex the smooth normal (xyz) and the occlusion
   * averaged with it (w). Within a part, the faces meeting at a vertex share their normal unless
   * they turn by more than the part's crease angle (`CREASE`): a cylinder, a loft or a rock
   * shades round, a box keeps its corners. Trunks and crown lumps keep their own normals.
   */
  soft: Float32Array;
  /**
   * The soft forms' color per vertex (linear rgb, WP-2.55b, D-380): the part's color, a patch
   * scheme's colors blended smoothly across the part in place of one per face, and a gentle
   * gradient up the part (`GRADIENT`), lighter toward its top (a wall's eaves, a roof's ridge).
   */
  tint: Float32Array;
  /**
   * The painted kit's texture coordinates per vertex (WP-2.55b): two in meters on the face
   * (across it level, up its slope; `faceUv` with +y up) and the triangle's material.
   */
  paint: Float32Array;
  /**
   * The painted kit's material per triangle (WP-2.55a, `materials.ts`): from its group's color
   * name or patch scheme; `MATERIAL.none` where it takes no texture.
   */
  material: Uint8Array;
  /** Color group index per triangle, into `groupNames`. */
  group: Uint16Array;
  groupNames: string[];
  emissives: Emissive[];
  bounds: { min: Vec3; max: Vec3 };
}

type V = Vec3;
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a: V) => Math.sqrt(dot(a, a));
const norm = (a: V): V => scale(a, 1 / (len(a) || 1));
const DEG = Math.PI / 180;

/**
 * The soft forms' crease angles (WP-2.55b, D-379): faces of one part that meet at a vertex
 * share their normal unless they turn by more than this. Curved primitives (lofts, cylinders,
 * blobs, skirts, trunks, arches, columns) shade round across their facets, so a cylinder of five
 * sides or more reads as round while its caps keep their rim; flat ones (boxes, houses,
 * frustums, wings, masts) keep every edge over 40° (P-037's table), so a box's corners and a
 * roof's ridge stay sharp.
 */
export const CREASE = { flat: 40 * DEG, curved: 75 * DEG } as const;
const CURVED_PARTS = new Set([
  'loft',
  'cylinder',
  'blob',
  'skirt',
  'trunk',
  'arch',
  'column',
  'wall',
]);
/** A part type's crease angle (rad). */
export function creaseOf(type: string): number {
  return CURVED_PARTS.has(type) ? CREASE.curved : CREASE.flat;
}
/**
 * The gentle gradient up each part of a building, a figure or a craft (WP-2.55b, D-380): a
 * group of a part is `1 - span / 2` times its color at its lowest point and `1 + span / 2` at its
 * highest, so walls lighten toward the eaves and roofs toward the ridge (P-037: "lighter toward
 * the eaves; roofs lighter toward the ridge"; figures "a soft vertical gradient"). Trees,
 * cover and landform props have their own paint and take none.
 */
export const GRADIENT = { span: 0.12 } as const;
const GRADED_CLASSES = new Set<ModelClass>(['building', 'person', 'craft']);

interface Tri {
  a: V;
  b: V;
  c: V;
  group: string;
  /** Per-vertex normals (a trunk's, a soft part's), else the face's. */
  na?: V;
  nb?: V;
  nc?: V;
  /** A soft part's lump: its own center and radii, and its index among the spec's soft parts. */
  lump?: Lump;
  /** Per-vertex value 0 (the crown's core) .. 1 (its rim), for soft parts. */
  value?: [number, number, number];
  /** The part it belongs to (a mirrored part shares its original's), for the soft forms. */
  part: number;
  /** The cosine of its part's crease angle (WP-2.55b, `creaseOf`). */
  crease: number;
}

/** A soft part of a painterly crown: its frame for normals and its solid for culling. */
interface Lump {
  id: number;
  center: V;
  radius: V;
  /** Whether a point lies well inside the part's solid (for dropping buried triangles). */
  inside: (p: V) => boolean;
}

/** Collects outward-facing triangles. */
class Sink {
  readonly tris: Tri[] = [];
  /** Normals for the next triangles' vertices (trunks), or null; and the soft lump, or null. */
  normals: ((p: V) => V) | null = null;
  lump: Lump | null = null;
  /** The part being emitted and the cosine of its crease angle (WP-2.55b). */
  part = 0;
  crease = Math.cos(CREASE.flat);
  tri(a: V, b: V, c: V, group: string, inside: V): void {
    const n = cross(sub(b, a), sub(c, a));
    const area = len(n);
    if (area < 1e-9) return;
    const centroid = scale(add(add(a, b), c), 1 / 3);
    const { part, crease } = this;
    const t: Tri =
      dot(n, sub(centroid, inside)) < 0
        ? { a, b: c, c: b, group, part, crease }
        : { a, b, c, group, part, crease };
    if (this.normals) {
      t.na = this.normals(t.a);
      t.nb = this.normals(t.b);
      t.nc = this.normals(t.c);
    }
    if (this.lump) t.lump = this.lump;
    this.tris.push(t);
  }
  quad(a: V, b: V, c: V, d: V, group: string, inside: V): void {
    this.tri(a, b, c, group, inside);
    this.tri(a, c, d, group, inside);
  }
  /** A triangle of a smooth surface with a normal at each corner, facing the way they do. */
  smooth(a: V, b: V, c: V, na: V, nb: V, nc: V, group: string): void {
    const n = cross(sub(b, a), sub(c, a));
    if (len(n) < 1e-9) return;
    const { part, crease } = this;
    this.tris.push(
      dot(n, add(add(na, nb), nc)) < 0
        ? { a, b: c, c: b, na, nb: nc, nc: nb, group, part, crease }
        : { a, b, c, na, nb, nc, group, part, crease },
    );
  }
  /** A convex polygon as a fan. */
  fan(pts: V[], group: string, inside: V): void {
    for (let i = 1; i + 1 < pts.length; i++) this.tri(pts[0]!, pts[i]!, pts[i + 1]!, group, inside);
  }
}

/** Turn about the y axis through `c` by `deg`. */
function yawAbout(c: V, deg: number): (p: V) => V {
  if (!deg) return (p) => p;
  const a = deg * DEG;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  return (p) => {
    const x = p[0] - c[0];
    const z = p[2] - c[2];
    return [c[0] + x * ca + z * sa, p[1], c[2] - x * sa + z * ca];
  };
}

/** Side quads between consecutive rings (same point count), plus flat end caps. */
function ringStack(s: Sink, rings: V[][], group: string, inside: V, caps = true): void {
  for (let i = 0; i + 1 < rings.length; i++) {
    const r0 = rings[i]!;
    const r1 = rings[i + 1]!;
    const n = r0.length;
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      s.quad(r0[k]!, r0[k1]!, r1[k1]!, r1[k]!, group, inside);
    }
  }
  if (caps) {
    s.fan(rings[0]!, group, inside);
    s.fan(rings[rings.length - 1]!, group, inside);
  }
}

function stationRing(st: Station, sides: number): V[] {
  const y = st.y ?? 0;
  const sq = st.square ?? 0;
  const out: V[] = [];
  for (let k = 0; k < sides; k++) {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    let c = Math.cos(a);
    let sn = Math.sin(a);
    const m = Math.max(Math.abs(c), Math.abs(sn));
    c = c * (1 - sq) + (c / m) * sq;
    sn = sn * (1 - sq) + (sn / m) * sq;
    out.push([st.x, y + st.h * sn, st.w * c]);
  }
  return out;
}

function loft(s: Sink, p: Extract<PartSpec, { type: 'loft' }>): void {
  const st = p.stations;
  const rings = st.map((x) => stationRing(x, p.sides));
  for (let i = 0; i + 1 < st.length; i++) {
    const mid: V = [(st[i]!.x + st[i + 1]!.x) / 2, ((st[i]!.y ?? 0) + (st[i + 1]!.y ?? 0)) / 2, 0];
    ringStack(s, [rings[i]!, rings[i + 1]!], p.group, mid, false);
  }
  const axis = (i: number): V => [st[i]!.x, st[i]!.y ?? 0, 0];
  const n = st.length;
  if (st[0]!.w > 0 && st[0]!.h > 0) s.fan(rings[0]!, p.group, axis(1));
  if (st[n - 1]!.w > 0 && st[n - 1]!.h > 0) s.fan(rings[n - 1]!, p.group, axis(n - 2));
}

function wing(s: Sink, p: Extract<PartSpec, { type: 'wing' }>): void {
  const d = (p.dihedral ?? 0) * DEG;
  const spanDir: V = p.vertical ? [0, Math.cos(d), Math.sin(d)] : [0, Math.sin(d), Math.cos(d)];
  const thick = norm(cross(spanDir, [1, 0, 0]));
  const t = p.thickness ?? 0.06;
  const section = (le: V, chord: number): V[] => [
    le,
    add(add(le, [-0.4 * chord, 0, 0]), scale(thick, (t * chord) / 2)),
    add(le, [-chord, 0, 0]),
    add(add(le, [-0.4 * chord, 0, 0]), scale(thick, (-t * chord) / 2)),
  ];
  const root = p.root;
  const tipLe = add(add(root, scale(spanDir, p.span)), [-p.span * Math.tan(p.sweep * DEG), 0, 0]);
  const r = section(root, p.rootChord);
  const q = section(tipLe, p.tipChord);
  const chordMid = (a: V[]) => scale(add(a[0]!, a[2]!), 0.5);
  const inside = scale(add(chordMid(r), chordMid(q)), 0.5);
  for (let k = 0; k < 4; k++) {
    const k1 = (k + 1) % 4;
    s.quad(r[k]!, r[k1]!, q[k1]!, q[k]!, p.group, inside);
  }
  s.fan(r, p.group, inside);
  s.fan(q, p.group, inside);
}

function box(s: Sink, p: Extract<PartSpec, { type: 'box' }>): void {
  const [cx, cy, cz] = p.center;
  const [sx, sy, sz] = p.size;
  const b = Math.min(p.bevel ?? 0, sx / 2, sy / 2, sz / 2);
  const turn = yawAbout(p.center, p.yaw ?? 0);
  const rect = (y: number, hx: number, hz: number): V[] =>
    [
      [cx - hx, y, cz - hz],
      [cx + hx, y, cz - hz],
      [cx + hx, y, cz + hz],
      [cx - hx, y, cz + hz],
    ].map((v) => turn(v as V));
  const y0 = cy - sy / 2;
  const y1 = cy + sy / 2;
  const rings =
    b > 0
      ? [rect(y0, sx / 2, sz / 2), rect(y1 - b, sx / 2, sz / 2), rect(y1, sx / 2 - b, sz / 2 - b)]
      : [rect(y0, sx / 2, sz / 2), rect(y1, sx / 2, sz / 2)];
  ringStack(s, rings, p.group, p.center);
}

function frustum(s: Sink, p: Extract<PartSpec, { type: 'frustum' }>): void {
  const [cx, cy, cz] = p.center;
  const turn = yawAbout(p.center, p.yaw ?? 0);
  const rect = (y: number, hx: number, hz: number): V[] =>
    [
      [cx - hx, y, cz - hz],
      [cx + hx, y, cz - hz],
      [cx + hx, y, cz + hz],
      [cx - hx, y, cz + hz],
    ].map((v) => turn(v as V));
  const inside: V = [cx, cy + p.height * 0.3, cz];
  const bottom = rect(cy, p.base[0] / 2, p.base[1] / 2);
  if (p.top[0] <= 0 || p.top[1] <= 0) {
    const apex: V = [cx, cy + p.height, cz];
    for (let k = 0; k < 4; k++) s.tri(bottom[k]!, bottom[(k + 1) % 4]!, apex, p.group, inside);
    s.fan(bottom, p.group, inside);
  } else {
    ringStack(s, [bottom, rect(cy + p.height, p.top[0] / 2, p.top[1] / 2)], p.group, inside);
  }
}

function cylinder(s: Sink, p: Extract<PartSpec, { type: 'cylinder' }>): void {
  const axis = sub(p.to, p.from);
  const a = norm(axis);
  const ref: V = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(a, ref));
  const v = cross(a, u);
  const ring = (c: V, r: number): V[] =>
    Array.from({ length: p.sides }, (_, k) => {
      const t = ((k + 0.5) / p.sides) * Math.PI * 2;
      return add(c, add(scale(u, r * Math.cos(t)), scale(v, r * Math.sin(t))));
    });
  const inside = scale(add(p.from, p.to), 0.5);
  ringStack(
    s,
    [ring(p.from, p.radius), ring(p.to, p.radius2 ?? p.radius)],
    p.group,
    inside,
    p.caps !== false,
  );
}

const ICO = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: V[] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map((x) => norm(x as V));
  const f = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  return f.map((x) => x.map((i) => v[i]!) as [V, V, V]);
})();

/**
 * A unit latitude-longitude sphere: `stacks` bands of `sides` quads, fans at the poles, each
 * ring turned half a step from the one above so the facets do not line up.
 */
function latLongSphere(sides: number, stacks: number): [V, V, V][] {
  const ring = (i: number): V[] => {
    if (i === 0) return [[0, 1, 0]];
    if (i === stacks) return [[0, -1, 0]];
    const th = (Math.PI * i) / stacks;
    return Array.from({ length: sides }, (_, k) => {
      const ph = (2 * Math.PI * (k + 0.5 * (i % 2))) / sides;
      return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)] as V;
    });
  };
  const out: [V, V, V][] = [];
  for (let i = 0; i < stacks; i++) {
    const r0 = ring(i);
    const r1 = ring(i + 1);
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      if (r0.length === 1) out.push([r0[0]!, r1[k]!, r1[k1]!]);
      else if (r1.length === 1) out.push([r0[k]!, r0[k1]!, r1[0]!]);
      else if (i % 2 === 0) {
        // Ring i+1 is turned half a step forward of ring i.
        out.push([r0[k]!, r0[k1]!, r1[k]!], [r0[k1]!, r1[k1]!, r1[k]!]);
      } else {
        out.push([r0[k]!, r1[k1]!, r1[k]!], [r0[k]!, r0[k1]!, r1[k1]!]);
      }
    }
  }
  return out;
}

/**
 * Broad waves over a unit sphere's points (WP-2.231a): 1 ± `amount`, the sum of five plane waves
 * of one to two and a half crests across it, their ways and phases by `seed`.
 */
function wavesOf(amount: number, seed: number): (q: V) => number {
  const waves = Array.from({ length: 5 }, (_, i) => {
    const h = (k: number) => hash(i, k, 23, seed);
    const way = norm([h(0) * 2 - 1, h(1) * 2 - 1, h(2) * 2 - 1]);
    return { way: scale(way, 1.6 + 2.4 * h(3)), phase: 2 * Math.PI * h(4), share: 1 / (1 + i / 3) };
  });
  const whole = waves.reduce((a, w) => a + w.share, 0) * 0.62;
  return (q) => {
    let v = 0;
    for (const w of waves) v += w.share * Math.sin(dot(q, w.way) + w.phase);
    return 1 + amount * Math.max(-1, Math.min(1, v / whole));
  };
}

/**
 * A closed surface of rings: a point, rings of `n` points each, a point (either may be left out:
 * an open end), shaded by its own slopes. `inside` is, per ring, a point the surface faces away
 * from; `lean` is added to its normals, to soften a broken face.
 */
function rings(s: Sink, rows: V[][], inside: V[], group: string, lean?: V): void {
  const n = Math.max(...rows.map((r) => r.length));
  const at = (i: number, k: number): V => {
    const r = rows[Math.min(rows.length - 1, Math.max(0, i))]!;
    return r.length === 1 ? r[0]! : r[((k % n) + n) % n]!;
  };
  const slopes = rows.map((r, i) =>
    r.map((p, k): V => {
      const out = sub(p, inside[i]!);
      if (r.length === 1) {
        // A pole: the mean of the slopes round it.
        const next = i === 0 ? 1 : i - 1;
        let sum: V = [0, 0, 0];
        for (let j = 0; j < n; j++)
          sum = add(sum, cross(sub(at(next, j), p), sub(at(next, j + 1), p)));
        return norm(dot(sum, out) < 0 ? scale(sum, -1) : sum);
      }
      const m = cross(sub(at(i, k + 1), at(i, k - 1)), sub(at(i + 1, k), at(i - 1, k)));
      return len(m) < 1e-12 ? norm(out) : norm(dot(m, out) < 0 ? scale(m, -1) : m);
    }),
  );
  const normals = lean ? slopes.map((r) => r.map((n) => norm(add(n, lean)))) : slopes;
  const nAt = (i: number, k: number) =>
    rows[i]!.length === 1 ? normals[i]![0]! : normals[i]![k % n]!;
  for (let i = 0; i + 1 < rows.length; i++)
    for (let k = 0; k < n; k++) {
      const [a, b, c, d] = [at(i, k), at(i, k + 1), at(i + 1, k + 1), at(i + 1, k)];
      const [na, nb, nc, nd] = [nAt(i, k), nAt(i, k + 1), nAt(i + 1, k + 1), nAt(i + 1, k)];
      if (rows[i]!.length > 1) s.smooth(a, b, c, na, nb, nc, group);
      if (rows[i + 1]!.length > 1) s.smooth(a, c, d, na, nc, nd, group);
    }
}

/** A smooth line through points of any dimension (Catmull-Rom), `t` 0..1 from end to end. */
function along(points: readonly (readonly number[])[], t: number): number[] {
  const n = points.length - 1;
  const i = Math.min(n - 1, Math.floor(t * n));
  const f = t * n - i;
  const p = (k: number): readonly number[] => {
    if (k < 0) return points[0]!.map((v, c) => 2 * v - points[1]![c]!);
    if (k > n) return points[n]!.map((v, c) => 2 * v - points[n - 1]![c]!);
    return points[k]!;
  };
  const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
  return b.map(
    (v, k) =>
      v +
      0.5 *
        f *
        (c[k]! -
          a[k]! +
          f * (2 * a[k]! - 5 * v + 4 * c[k]! - d[k]! + f * (3 * (v - c[k]!) + d[k]! - a[k]!))),
  );
}

/** A limb along a smooth line (`limb`). */
function limb(s: Sink, p: Extract<PartSpec, { type: 'limb' }>): void {
  const { sides, segments } = p;
  const seed = p.seed ?? 0;
  const swell = p.waves ? wavesOf(p.waves, seed) : null;
  const line = Array.from({ length: segments + 1 }, (_, i) => along(p.points, i / segments));
  const center = line.map(([x, y, z]): V => [x!, y!, z!]);
  // Its frame, carried along without a twist.
  const way = center.map((_, i) =>
    norm(sub(center[Math.min(segments, i + 1)]!, center[Math.max(0, i - 1)]!)),
  );
  const ref: V = Math.abs(way[0]![1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u = norm(cross(way[0]!, ref));
  const turn = 2 * Math.PI * hash(1, 2, 3, seed);
  let run = 0;
  const frames = center.map((c, i) => {
    const w = way[i]!;
    u = norm(sub(u, scale(w, dot(u, w))));
    if (i > 0) run += len(sub(c, center[i - 1]!));
    return { c, w, u, v: cross(w, u), run };
  });
  const spoke = (f: (typeof frames)[number], th: number): V =>
    add(scale(f.u, Math.cos(th)), scale(f.v, Math.sin(th)));
  const ring = frames.map((f, i) => {
    const r = Math.max(0.004, line[i]![3]!);
    const t = i / segments;
    return Array.from({ length: sides }, (_, k): V => {
      const th = (2 * Math.PI * k) / sides;
      let q = 1;
      // Ridges wander a little round the limb, so they never run dead straight.
      if (p.ridges)
        q +=
          (p.ridge ?? 0.06) *
          (1 - 2 * Math.abs(Math.sin((p.ridges * th) / 2)) ** 1.5) *
          (0.7 + 0.6 * hash(k, i >> 1, 5, seed));
      if (p.lobes) q += (p.lobe ?? 0.2) * Math.cos(p.lobes * th + turn) * (1 - smooth01(4 * t));
      if (swell) q *= swell([Math.cos(th), Math.sin(th), f.run / (3 * p.points[0]![3])]);
      return add(f.c, scale(spoke(f, th), r * q));
    });
  });
  const rows: V[][] = [...ring];
  const inside: V[] = [...center];
  for (const last of [false, true]) {
    const kind = (last ? p.end : p.start) ?? 'open';
    if (kind === 'open') continue;
    const f = frames[last ? segments : 0]!;
    const edge = ring[last ? segments : 0]!;
    const r = line[last ? segments : 0]![3]!;
    const out = scale(f.w, last ? 1 : -1);
    const put = (row: V[], c: V) => {
      if (last) {
        rows.push(row);
        inside.push(c);
      } else {
        rows.unshift(row);
        inside.unshift(c);
      }
    };
    if (kind === 'round') {
      const cap = (k: number, d: number) =>
        put(
          edge.map((q) => add(add(f.c, scale(sub(q, f.c), k)), scale(out, d * r))),
          f.c,
        );
      if (sides > 6) cap(0.86, 0.42);
      cap(sides > 6 ? 0.55 : 0.68, sides > 6 ? 0.72 : 0.55);
      put([add(f.c, scale(out, 0.85 * r))], f.c);
      continue;
    }
    // Torn: the rim in uneven tongues, one side longest, and the torn face sunk behind them.
    const h = (k: number) => hash(k, last ? 1 : 0, 11, seed);
    const tongue = (th: number) =>
      r *
      (0.55 +
        0.5 * Math.cos(th - 6.28 * h(0)) +
        0.32 * Math.sin(2 * th + 6.28 * h(1)) +
        0.24 * Math.sin(3 * th + 6.28 * h(2)) +
        0.12 * Math.sin(5 * th + 6.28 * h(3)));
    const rim = edge.map((q, k) => {
      const d = Math.max(0, tongue((2 * Math.PI * k) / sides));
      return add(add(f.c, scale(sub(q, f.c), 1 - (0.1 * d) / r)), scale(out, d));
    });
    put(rim, f.c);
    const face = (share: number, sink: number) =>
      rim.map((q, k): V => {
        const o = sub(q, f.c);
        const d = dot(o, out);
        const across = sub(o, scale(out, d));
        const up = d * (0.25 + 0.75 * share) * sink + r * 0.04 * (hash(k, 7, 3, seed) - 0.5);
        return add(add(f.c, scale(across, share)), scale(out, up));
      });
    const inner = [rim, face(0.74, 0.78), face(0.38, 0.6)];
    const mid = add(f.c, scale(out, 0.22 * r));
    // Seen from outside: what it faces away from lies a trunk's length within.
    const back = add(f.c, scale(out, -4 * r));
    rings(s, [...inner, [mid]], [back, back, back, back], 'wood', scale(out, 1.4));
  }
  rings(s, rows, inside, p.group);
}

/** The ragged disc of earth under a fallen tree (`plate`). */
function plate(s: Sink, p: Extract<PartSpec, { type: 'plate' }>): void {
  const seed = p.seed ?? 0;
  const ragged = p.ragged ?? 0.12;
  const lumps = p.waves ?? 0.3;
  const bands = 2 * p.rings;
  const h = (k: number) => 2 * Math.PI * hash(k, 3, 17, seed);
  const reach = (th: number) =>
    1 +
    ragged *
      (0.4 * Math.sin(2 * th + h(0)) +
        0.35 * Math.sin(3 * th + h(1)) +
        0.3 * Math.sin(5 * th + h(2)) +
        0.2 * Math.sin(7 * th + h(4)));
  const rows: V[][] = [];
  for (let i = 0; i <= bands; i++) {
    const a = (Math.PI * i) / bands;
    const pole = i === 0 || i === bands;
    rows.push(
      Array.from({ length: pole ? 1 : p.sides }, (_, k): V => {
        const th = (2 * Math.PI * k) / p.sides;
        // A disc, not a ball: wide soon, its faces nearly flat.
        const across = pole ? 0 : Math.sin(a) ** 0.8;
        const out = across * p.radius * (1 + (reach(th) - 1) * across ** 2);
        const y = out * Math.sin(th);
        const z = out * Math.cos(th);
        const side = Math.cos(a) < 0 ? 1 : -1;
        const q: V = [side * 9, (3.2 * y) / p.radius, (3.2 * z) / p.radius];
        const lump =
          1 +
          lumps * 2 * (valueNoise(q, seed) - 0.5) +
          lumps * (valueNoise(scale(q, 2.3), seed) - 0.5);
        const deep = side * 0.5 * p.thickness * Math.abs(Math.cos(a)) ** 0.65 * lump;
        return [p.center[0] + deep, p.center[1] + y, p.center[2] + z];
      }),
    );
  }
  rings(
    s,
    rows,
    rows.map(() => p.center),
    p.group,
  );
}

/** A fern's leaf, both faces of each leaflet (`frond`). */
function frond(s: Sink, p: Extract<PartSpec, { type: 'frond' }>): void {
  const yaw = (p.yaw ?? 0) * DEG;
  const out: V = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const side: V = [Math.sin(yaw), 0, Math.cos(yaw)];
  const droop = p.droop ?? 0.3 * p.rise;
  // The midrib: a quadratic curve up over the crest and down to the tip.
  const rib = (t: number): V => {
    const u = 1 - t;
    const x = p.length * (2 * u * t * 0.38 + t * t);
    const y = 2 * u * t * (p.rise * 1.45) + t * t * (p.rise - droop);
    return add(add(p.from, scale(out, x)), [0, y, 0]);
  };
  const wide = (t: number) => p.width * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * t) ** 0.75);
  for (let i = 0; i < p.segments; i++) {
    const t0 = 0.12 + (0.88 * i) / p.segments;
    const t1 = 0.12 + (0.88 * (i + 1)) / p.segments;
    const a = rib(t0);
    const b = rib(t1);
    const reach = rib(Math.min(1, t1 + 0.35 / Math.min(p.segments, 6)));
    for (const k of [-1, 1]) {
      const w = i === p.segments - 1 ? 0.25 * p.width : wide((t0 + t1) / 2);
      // The leaflets hang a little under the midrib, so a frond has a ridge.
      const tip = add(add(reach, scale(side, k * w)), [0, -0.3 * w, 0]);
      const n = norm(cross(sub(b, a), sub(tip, a)));
      const mid = scale(add(add(a, b), tip), 1 / 3);
      s.tri(a, b, tip, p.group, sub(mid, n));
      s.tri(a, b, tip, p.group, add(mid, n));
    }
  }
}

function blob(s: Sink, p: Extract<PartSpec, { type: 'blob' }>): void {
  let tris = p.sides ? latLongSphere(p.sides, p.stacks ?? 4) : ICO;
  for (let d = 0; d < (p.sides ? 0 : Math.min(2, p.detail ?? 0)); d++) {
    tris = tris.flatMap(([a, b, c]) => {
      const ab = norm(add(a, b));
      const bc = norm(add(b, c));
      const ca = norm(add(c, a));
      return [
        [a, ab, ca],
        [ab, b, bc],
        [ca, bc, c],
        [ab, bc, ca],
      ] as [V, V, V][];
    });
  }
  const [rx, ry, rz] = p.radius;
  // Jitter: each vertex of the unit sphere moves along its radius by a hash of where it
  // is, so faces sharing a vertex stay welded and the blob stays closed.
  const j = p.jitter ?? 0;
  const seed = p.seed ?? 0;
  const swell = p.waves ? wavesOf(p.waves, seed) : null;
  const lump = (q: V): V => {
    if (swell) q = scale(q, swell(q));
    if (!j) return q;
    const k = (x: number) => Math.round(x * 1e4);
    const f = 1 + j * (2 * hash(k(q[0]), k(q[1]), k(q[2]), seed) - 1);
    return scale(q, f);
  };
  const place = (u: V): V => {
    const q = lump(u);
    const y = p.half ? Math.max(0, q[1]) : q[1];
    return [p.center[0] + q[0] * rx, p.center[1] + y * ry, p.center[2] + q[2] * rz];
  };
  const inside: V = p.half ? add(p.center, [0, ry * 0.3, 0]) : p.center;
  for (const [a, b, c] of tris) {
    if (p.half && a[1] + b[1] + c[1] < 0) continue;
    s.tri(place(a), place(b), place(c), p.group, inside);
  }
}

/**
 * A skirt's profile: (share of the radius out from the axis, share of the height below the
 * top) from the top round the rim and under it back toward the trunk. The rim curls under by
 * `droop`; the last point closes on the axis.
 */
function skirtProfile(droop: number): [number, number][] {
  return [
    [0, 0],
    [0.5, -0.34],
    [0.88, -0.78],
    [1, -1],
    [0.8, -1 - droop],
    [0.22, -0.72 - droop * 0.5],
  ];
}

/** Whether (r, y) lies inside a closed polygon of (r, y) points (even-odd). */
function insidePolygon(poly: [number, number][], r: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ri, yi] = poly[i]!;
    const [rj, yj] = poly[j]!;
    if (yi > y !== yj > y && r < ((rj - ri) * (y - yi)) / (yj - yi) + ri) inside = !inside;
  }
  return inside;
}

function skirt(s: Sink, p: Extract<PartSpec, { type: 'skirt' }>): void {
  const [cx, top, cz] = p.center;
  const R = p.radius;
  const H = p.height;
  const droop = p.droop ?? 0.15;
  const scallop = p.scallop ?? 0.12;
  const seed = p.seed ?? 0;
  const prof = skirtProfile(droop);
  // The rim and the lip waver together, by angle; the shoulder by half as much.
  const waver = (k: number) => 1 + scallop * (2 * hash(k, 3, 11, seed) - 1);
  const ring = (i: number): V[] =>
    Array.from({ length: p.sides }, (_, k) => {
      const [fr, fy] = prof[i]!;
      const a = ((k + 0.5 * (i % 2)) / p.sides) * Math.PI * 2;
      const w = i === 1 ? (1 + waver(k)) / 2 : i >= 2 ? waver(k) : 1;
      // The rim hangs lower where it reaches further out.
      const dy = i >= 2 ? (w - 1) * 0.5 * H : 0;
      return [cx + R * fr * w * Math.cos(a), top + H * fy - dy, cz + R * fr * w * Math.sin(a)];
    });
  const apex: V = [cx, top, cz];
  const inside: V = [cx, top - 0.6 * H, cz];
  const rings = prof.slice(1).map((_, i) => ring(i + 1));
  for (let k = 0; k < p.sides; k++)
    s.tri(apex, rings[0]![k]!, rings[0]![(k + 1) % p.sides]!, p.group, inside);
  for (let i = 0; i + 1 < rings.length; i++) {
    const r0 = rings[i]!;
    const r1 = rings[i + 1]!;
    for (let k = 0; k < p.sides; k++) {
      const k1 = (k + 1) % p.sides;
      // Odd rings are turned half a step: pair each vertex with its neighbors.
      // rings[i] is profile point i + 1: even i are turned, odd i are not.
      if (i % 2 === 1)
        s.quad(r0[k]!, r0[k1]!, r1[k]!, r1[(k + p.sides - 1) % p.sides]!, p.group, inside);
      else s.quad(r0[k]!, r0[k1]!, r1[k1]!, r1[k]!, p.group, inside);
    }
  }
  s.fan(rings[rings.length - 1]!, p.group, inside);
}

/** The solid of a skirt, for culling: inside its profile shrunk by `margin`. */
function skirtInside(p: Extract<PartSpec, { type: 'skirt' }>, margin: number): (q: V) => boolean {
  const prof = skirtProfile(p.droop ?? 0.15);
  const poly: [number, number][] = [...prof, [0, prof[prof.length - 1]![1]]];
  const scallop = p.scallop ?? 0.12;
  const k = (1 - scallop) * margin;
  return (q) => {
    const r = Math.hypot(q[0] - p.center[0], q[2] - p.center[2]) / (p.radius * k);
    const y = (q[1] - p.center[1]) / p.height;
    return (
      insidePolygon(poly, r, y) &&
      insidePolygon(poly, r, y - 0.06) &&
      insidePolygon(poly, r, y + 0.06)
    );
  };
}

function trunk(s: Sink, p: Extract<PartSpec, { type: 'trunk' }>): void {
  const axis = sub(p.to, p.from);
  const length = len(axis);
  const a = norm(axis);
  const ref: V = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(a, ref));
  const v = cross(a, u);
  const yaw = (p.bendYaw ?? 0) * DEG;
  const side = add(scale(u, Math.cos(yaw)), scale(v, Math.sin(yaw)));
  const segments = p.segments ?? 4;
  const r2 = p.radius2 ?? p.radius;
  const flare = p.flare ?? 0;
  const swell = p.waves ? wavesOf(p.waves, p.seed ?? 0) : null;
  const centers: V[] = [];
  const rings: V[][] = [];
  for (let i = 0; i <= segments; i++) {
    // Rings closer together toward the base, where the flare is.
    const t = (i / segments) ** (flare > 0 ? 1.6 : 1);
    const d = t * length;
    const c = add(add(p.from, scale(axis, t)), scale(side, (p.bend ?? 0) * Math.sin(Math.PI * t)));
    const f = flare > 0 ? 1 + flare * (1 - smooth01(d / 2.6)) : 1;
    const r = (p.radius + (r2 - p.radius) * t) * f;
    // Its two ends stay round, so a cut face closes one and the next piece carries on from it.
    const still = smooth01(5 * Math.min(t, 1 - t));
    centers.push(c);
    rings.push(
      Array.from({ length: p.sides }, (_, k) => {
        const th = ((k + 0.5) / p.sides) * Math.PI * 2;
        const w = swell
          ? r * (1 + still * (swell([Math.cos(th), Math.sin(th), d / (3 * p.radius)]) - 1))
          : r;
        return add(c, add(scale(u, w * Math.cos(th)), scale(v, w * Math.sin(th))));
      }),
    );
  }
  // Normals out from the axis at the nearest ring's center.
  const prev = s.normals;
  s.normals = (q) => {
    let best = centers[0]!;
    let bd = Infinity;
    for (const c of centers) {
      const d = len(sub(q, c));
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    const out = sub(q, best);
    return norm(sub(out, scale(a, dot(out, a))));
  };
  for (let i = 0; i < segments; i++)
    ringStack(
      s,
      [rings[i]!, rings[i + 1]!],
      p.group,
      scale(add(centers[i]!, centers[i + 1]!), 0.5),
      false,
    );
  s.normals = prev;
}

function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function arch(s: Sink, p: Extract<PartSpec, { type: 'arch' }>, door: string): void {
  const [cx, cy, cz] = p.center;
  const turn = yawAbout(p.center, p.yaw ?? 0);
  const profile = (x: number): V[] =>
    Array.from({ length: p.sides + 1 }, (_, k) => {
      const th = (k / p.sides) * Math.PI;
      return turn([x, cy + p.height * Math.sin(th), cz - (p.width / 2) * Math.cos(th)]);
    });
  const back = profile(cx - p.length / 2);
  const front = profile(cx + p.length / 2);
  for (let k = 0; k < p.sides; k++) {
    const inside = turn([cx, cy, cz]);
    s.quad(back[k]!, back[k + 1]!, front[k + 1]!, front[k]!, p.group, inside);
  }
  const center = turn([cx, cy + p.height * 0.3, cz]);
  s.fan(back, p.group, center);
  s.fan(front, door, center);
}

function house(s: Sink, p: Extract<PartSpec, { type: 'house' }>): void {
  const [cx, cy, cz] = p.center;
  const [sx, sy, sz] = p.size;
  const turn = yawAbout(p.center, p.yaw ?? 0);
  const inside = turn([cx, cy + sy * 0.5, cz]);
  const at = (x: number, y: number, z: number) => turn([cx + x, cy + y, cz + z]);
  const hx = sx / 2;
  const hz = sz / 2;
  const b = [at(-hx, 0, -hz), at(hx, 0, -hz), at(hx, 0, hz), at(-hx, 0, hz)];
  const t = [at(-hx, sy, -hz), at(hx, sy, -hz), at(hx, sy, hz), at(-hx, sy, hz)];
  for (let k = 0; k < 4; k++)
    s.quad(b[k]!, b[(k + 1) % 4]!, t[(k + 1) % 4]!, t[k]!, p.group, inside);
  if (p.roof <= 0) {
    s.fan(t, p.roofGroup, inside);
    return;
  }
  const r0 = at(-hx, sy + p.roof, 0);
  const r1 = at(hx, sy + p.roof, 0);
  s.quad(t[0]!, t[1]!, r1, r0, p.roofGroup, inside);
  s.quad(t[2]!, t[3]!, r0, r1, p.roofGroup, inside);
  s.tri(t[3]!, t[0]!, r0, p.group, inside);
  s.tri(t[1]!, t[2]!, r1, p.group, inside);
}

function mast(s: Sink, p: Extract<PartSpec, { type: 'mast' }>): void {
  const [cx, cy, cz] = p.center;
  const corner = (k: number, y: number, w: number): V => {
    const sx = k === 0 || k === 3 ? -1 : 1;
    const sz = k < 2 ? -1 : 1;
    return [cx + (sx * w) / 2, cy + y, cz + (sz * w) / 2];
  };
  const r = Math.max(0.08, p.base * 0.04);
  const strut = (a: V, b: V) =>
    cylinder(s, {
      type: 'cylinder',
      group: p.group,
      from: a,
      to: b,
      radius: r,
      sides: 3,
      caps: false,
    });
  const wAt = (y: number) => p.base + ((p.top - p.base) * y) / p.height;
  for (let k = 0; k < 4; k++) strut(corner(k, 0, p.base), corner(k, p.height, p.top));
  const levels = 2;
  for (let l = 0; l < levels; l++) {
    const y0 = (l / levels) * p.height;
    const y1 = ((l + 1) / levels) * p.height;
    for (let k = 0; k < 4; k++) {
      const k1 = (k + 1) % 4;
      strut(corner(k, y0, wAt(y0)), corner(k1, y1, wAt(y1)));
      strut(corner(k1, y0, wAt(y0)), corner(k, y1, wAt(y1)));
    }
  }
}

function emitPart(s: Sink, p: PartSpec, groups: Record<string, string>): void {
  switch (p.type) {
    case 'loft':
      return loft(s, p);
    case 'wing':
      return wing(s, p);
    case 'box':
      return box(s, p);
    case 'frustum':
      return frustum(s, p);
    case 'cylinder':
      return cylinder(s, p);
    case 'blob':
      return blob(s, p);
    case 'skirt':
      return skirt(s, p);
    case 'trunk':
      return trunk(s, p);
    case 'limb':
      return limb(s, p);
    case 'plate':
      return plate(s, p);
    case 'frond':
      return frond(s, p);
    case 'arch':
      return arch(s, p, 'door' in groups ? 'door' : 'opening');
    case 'house':
      return house(s, p);
    case 'mast':
      return mast(s, p);
    case 'column':
      return column(s, p);
    case 'wall':
      return wall(s, p);
  }
}

/** A symmetric profile extruded along x, cut into segments, both ends capped (`wall`). */
function wall(s: Sink, p: Extract<PartSpec, { type: 'wall' }>): void {
  const [cx, cy, cz] = p.center;
  const n = p.segments ?? 1;
  const prof = p.profile;
  const top = prof[prof.length - 1]![0];
  const inside: V = [cx, cy + top / 2, cz];
  // The section's ring: up the right side (+z), over the ridge, down the left.
  const ring = (x: number): V[] => {
    const right = prof.map(([y, w]) => [x, cy + y, cz + w] as V);
    const left = prof
      .slice()
      .reverse()
      .filter(([, w]) => w > 0)
      .map(([y, w]) => [x, cy + y, cz - w] as V);
    return [...right, ...left];
  };
  const rings: V[][] = [];
  for (let i = 0; i <= n; i++) rings.push(ring(cx - p.length / 2 + (p.length * i) / n));
  for (let i = 0; i < n; i++) {
    const a = rings[i]!;
    const b = rings[i + 1]!;
    const mid: V = [(a[0]![0] + b[0]![0]) / 2, inside[1], cz];
    for (let k = 0; k + 1 < a.length; k++) s.quad(a[k]!, b[k]!, b[k + 1]!, a[k + 1]!, p.group, mid);
  }
  for (const r of [rings[0]!, rings[n]!]) {
    const c: V = [r[0]![0], inside[1], cz];
    s.fan(r, p.group, c);
  }
}

function column(s: Sink, p: Extract<PartSpec, { type: 'column' }>): void {
  const j = p.jitter ?? 0;
  const seed = p.seed ?? 0;
  const rings: V[][] = p.rings.map((ring, i) =>
    Array.from({ length: p.sides }, (_, k) => {
      const t = ((k + 0.5) / p.sides) * Math.PI * 2;
      const f = 1 + j * (2 * hash(i, k, 7, seed) - 1);
      const r = ring.r * f;
      return [(ring.x ?? 0) + r * Math.cos(t), ring.y, (ring.z ?? 0) + r * Math.sin(t)] as V;
    }),
  );
  const axis = (i: number): V => [p.rings[i]!.x ?? 0, p.rings[i]!.y, p.rings[i]!.z ?? 0];
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = axis(i);
    const b = axis(i + 1);
    ringStack(s, [rings[i]!, rings[i + 1]!], p.group, scale(add(a, b), 0.5), false);
  }
  const n = rings.length;
  s.fan(rings[0]!, p.group, axis(Math.min(1, n - 1)));
  const last = rings[n - 1]!;
  const topH = p.top ?? 0;
  if (topH > 0) {
    const c = axis(n - 1);
    const apex: V = [c[0], c[1] + topH, c[2]];
    for (let k = 0; k < last.length; k++)
      s.tri(last[k]!, last[(k + 1) % last.length]!, apex, p.group, axis(Math.max(0, n - 2)));
  } else s.fan(last, p.group, axis(Math.max(0, n - 2)));
}

// ---- Color ----

/** A hash of three integers and a seed to [0, 1). */
function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** Smooth value noise in [0, 1). */
function valueNoise(p: V, seed: number): number {
  const i = p.map(Math.floor) as V;
  const f = p.map((x, k) => {
    const t = x - i[k]!;
    return t * t * (3 - 2 * t);
  });
  let out = 0;
  for (let dz = 0; dz < 2; dz++)
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? f[0]! : 1 - f[0]!) * (dy ? f[1]! : 1 - f[1]!) * (dz ? f[2]! : 1 - f[2]!);
        out += w * hash(i[0] + dx, i[1] + dy, i[2] + dz, seed);
      }
  return out;
}

function stringSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}

function patchColor(scheme: PatchScheme, center: V, normal: V, seed: number): string {
  if (scheme.underside && normal[1] < -0.3) return scheme.underside;
  const n = scheme.colors.length;
  if (n === 1) return scheme.colors[0]!;
  // Symmetric across the centerline, so mirrored halves (both wings) match.
  const mirrored: V = [center[0], center[1], Math.abs(center[2])];
  const v = valueNoise(scale(mirrored, 1 / scheme.patch), seed);
  // Spread the noise's middle-heavy distribution over the colors.
  const u = Math.min(0.999, Math.max(0, (v - 0.2) / 0.6));
  return scheme.colors[Math.floor(u * n)]!;
}

/**
 * A patch scheme's color at a vertex for the soft forms (WP-2.55b, D-380): the same noise as
 * `patchColor`, read at the vertex and blended between neighboring colors rather than picking
 * one per face, so the scheme's colors flow across a part as a gentle gradient. Linear rgb.
 */
function smoothPatchColor(scheme: PatchScheme, p: V, faceNormal: V, seed: number): V {
  if (scheme.underside && faceNormal[1] < -0.3) return hexToLinear(scheme.underside);
  const n = scheme.colors.length;
  if (n === 1) return hexToLinear(scheme.colors[0]!);
  const mirrored: V = [p[0], p[1], Math.abs(p[2])];
  const v = valueNoise(scale(mirrored, 1 / scheme.patch), seed);
  const u = Math.min(1, Math.max(0, (v - 0.2) / 0.6)) * (n - 1);
  const i = Math.min(n - 2, Math.floor(u));
  const f = u - i;
  const a = hexToLinear(scheme.colors[i]!);
  const b = hexToLinear(scheme.colors[i + 1]!);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** A group's color as hex, `patch` read as magenta (the crown's core and rim are never patches). */
function hexOf(groups: Record<string, string>, group: string): string {
  const h = groupHex(groups, group);
  return h === 'patch' ? '#FF00FF' : h;
}

/** A group's color as hex: its entry in the spec (hex or model color name), or the group's own name. */
function groupHex(groups: Record<string, string>, group: string): string | 'patch' {
  const c = groups[group] ?? group;
  if (c === 'patch') return c;
  return c.startsWith('#') ? c : (MODEL_COLORS[c] ?? '#FF00FF');
}

// ---- Ambient occlusion ----

const AO_RAYS = 8;
const AO_STRENGTH = 0.55;

function rayHits(o: V, d: V, tri: Tri, maxT: number): boolean {
  // Möller–Trumbore.
  const e1 = sub(tri.b, tri.a);
  const e2 = sub(tri.c, tri.a);
  const pv = cross(d, e2);
  const det = dot(e1, pv);
  if (Math.abs(det) < 1e-12) return false;
  const inv = 1 / det;
  const tv = sub(o, tri.a);
  const u = dot(tv, pv) * inv;
  if (u < 0 || u > 1) return false;
  const qv = cross(tv, e1);
  const v = dot(d, qv) * inv;
  if (v < 0 || u + v > 1) return false;
  const t = dot(e2, qv) * inv;
  return t > 0 && t < maxT;
}

function bakeAo(
  tris: Tri[],
  normals: V[],
  range: number,
  ground: boolean,
  groundReach = 2.5,
): Float32Array {
  const out = new Float32Array(tris.length * 3);
  const centers = tris.map((t) => scale(add(add(t.a, t.b), t.c), 1 / 3));
  const radii = tris.map((t, i) =>
    Math.max(len(sub(t.a, centers[i]!)), len(sub(t.b, centers[i]!)), len(sub(t.c, centers[i]!))),
  );
  const eps = range * 1e-3;
  for (let i = 0; i < tris.length; i++) {
    // Soft parts and trunks: the ground's term alone (finish).
    if (tris[i]!.na) continue;
    const n = normals[i]!;
    const ref: V = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm(cross(n, ref));
    const v = cross(n, u);
    const dirs: V[] = [];
    for (let k = 0; k < AO_RAYS; k++) {
      const a = (k / AO_RAYS) * Math.PI * 2;
      dirs.push(
        norm(add(scale(n, 0.7), add(scale(u, 0.7 * Math.cos(a)), scale(v, 0.7 * Math.sin(a))))),
      );
    }
    const t = tris[i]!;
    const verts = [t.a, t.b, t.c];
    // Candidate occluders within reach of the triangle.
    const c = centers[i]!;
    const reach = range + radii[i]!;
    const near: Tri[] = [];
    for (let j = 0; j < tris.length; j++) {
      if (j === i) continue;
      if (len(sub(centers[j]!, c)) - radii[j]! < reach) near.push(tris[j]!);
    }
    for (let k = 0; k < 3; k++) {
      // Start a little inside the face toward its center, off the surface.
      const o = add(add(verts[k]!, scale(sub(c, verts[k]!), 0.05)), scale(n, eps));
      let hits = 0;
      for (const d of dirs) {
        for (const q of near) {
          if (rayHits(o, d, q, range)) {
            hits++;
            break;
          }
        }
      }
      let ao = 1 - (AO_STRENGTH * hits) / AO_RAYS;
      if (ground) {
        const y = Math.max(0, verts[k]![1]);
        const g = Math.min(1, y / groundReach);
        ao *= 0.7 + 0.3 * g * g * (3 - 2 * g);
      }
      out[i * 3 + k] = ao;
    }
  }
  return out;
}

// ---- Build ----

export interface BuildOptions {
  /** Patch scheme override (palettes.ts SCHEMES). */
  scheme?: string;
  /** Skip ambient occlusion (all 1): faster, for previews of very large models. */
  noAo?: boolean;
}

export function buildModel(spec: ModelSpec, options: BuildOptions = {}): BuiltModel {
  const sink = new Sink();
  emitParts(sink, spec.parts, spec.groups);
  for (const r of spec.rotors ?? []) {
    sink.part++;
    sink.crease = Math.cos(CREASE.curved);
    rotorHub(sink, r);
    sink.part++;
    sink.crease = Math.cos(CREASE.flat);
    rotorBlades(sink, r);
  }
  return finish(spec, shapeCrown(sink.tris, spec.crown?.blend ?? 0.5), options);
}

function emitParts(sink: Sink, parts: PartSpec[], groups: Record<string, string>): void {
  let lumps = 0;
  for (const p of parts) {
    const start = sink.tris.length;
    sink.part++;
    sink.crease = Math.cos(creaseOf(p.type));
    sink.lump = p.soft ? lumpOf(p, lumps++) : null;
    emitPart(sink, p, groups);
    sink.lump = null;
    if (p.mirror) {
      const n = sink.tris.length;
      const m = (v: V): V => [v[0], v[1], -v[2]];
      const mirrored = (l: Lump): Lump => ({
        id: lumps++,
        center: m(l.center),
        radius: l.radius,
        inside: (q) => l.inside(m(q)),
      });
      const lump = sink.tris[start]?.lump ? mirrored(sink.tris[start]!.lump!) : undefined;
      for (let i = start; i < n; i++) {
        const t = sink.tris[i]!;
        // Reflection reverses orientation: swap two corners.
        const r: Tri = {
          a: m(t.a),
          b: m(t.c),
          c: m(t.b),
          group: t.group,
          part: t.part,
          crease: t.crease,
        };
        if (t.na) {
          r.na = m(t.na);
          r.nb = m(t.nc!);
          r.nc = m(t.nb!);
        }
        if (lump) r.lump = lump;
        sink.tris.push(r);
      }
    }
  }
}

/** A soft part's lump: its frame for normals, and its solid shrunk a little for culling. */
function lumpOf(p: PartSpec, id: number): Lump {
  if (p.type === 'skirt')
    return {
      id,
      // The skirt's own center lies on its axis a little above its rim, so its top faces up,
      // its rim out and a little down, and its underside down.
      center: [p.center[0], p.center[1] - 0.62 * p.height, p.center[2]],
      radius: [p.radius, 0.7 * p.height, p.radius],
      inside: skirtInside(p, 0.86),
    };
  if (p.type === 'cylinder') {
    const r = Math.max(p.radius, p.radius2 ?? p.radius);
    const half = len(sub(p.to, p.from)) / 2;
    const center = scale(add(p.from, p.to), 0.5);
    return {
      id,
      center,
      radius: [r, half, r],
      inside: (q) => {
        const x = (q[0] - center[0]) / r;
        const y = (q[1] - center[1]) / half;
        const z = (q[2] - center[2]) / r;
        return x * x + y * y + z * z < 0.5;
      },
    };
  }
  if (p.type !== 'blob') throw new Error(`a ${p.type} cannot be soft`);
  const k = (1 - (p.jitter ?? 0)) * 0.9;
  const [rx, ry, rz] = p.radius;
  return {
    id,
    center: p.center,
    radius: p.radius,
    inside: (q) => {
      const x = (q[0] - p.center[0]) / rx;
      const y = (q[1] - p.center[1]) / ry;
      const z = (q[2] - p.center[2]) / rz;
      return x * x + y * y + z * z < k * k && (!p.half || y > 0.05);
    },
  };
}

/**
 * The painterly crown (WP-2.46): drops triangles buried in another soft part, gives soft parts
 * their blended normals and every soft vertex its value from the crown's core to its rim.
 */
function shapeCrown(tris: Tri[], blend: number): Tri[] {
  const lumps = new Map<number, Lump>();
  for (const t of tris) if (t.lump) lumps.set(t.lump.id, t.lump);
  if (lumps.size === 0) return tris;
  const solids = [...lumps.values()];
  const buried = (t: Tri) =>
    solids.some((l) => l !== t.lump && l.inside(t.a) && l.inside(t.b) && l.inside(t.c));
  const kept = tris.filter((t) => !buried(t));
  // The crown: the box round the soft parts' kept vertices, as an ellipsoid.
  const lo: V = [Infinity, Infinity, Infinity];
  const hi: V = [-Infinity, -Infinity, -Infinity];
  for (const t of kept) {
    if (!t.lump) continue;
    for (const q of [t.a, t.b, t.c])
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, q[k]!);
        hi[k] = Math.max(hi[k]!, q[k]!);
      }
  }
  const center = scale(add(lo, hi), 0.5);
  const radius = scale(sub(hi, lo), 0.5);
  const local = (q: V, c: V, r: V): V => [
    (q[0] - c[0]) / r[0],
    (q[1] - c[1]) / r[1],
    (q[2] - c[2]) / r[2],
  ];
  // The ellipsoid's normal at q: the gradient of |local(q)|².
  const out = (q: V, c: V, r: V): V => {
    const l = local(q, c, r);
    return norm([l[0] / r[0], l[1] / r[1], l[2] / r[2]]);
  };
  for (const t of kept) {
    const l = t.lump;
    if (!l) continue;
    const corners = [t.a, t.b, t.c];
    const normals = corners.map((q) => {
      const own = out(q, l.center, l.radius);
      const whole = out(q, center, radius);
      return norm(add(scale(own, 1 - blend), scale(whole, blend)));
    });
    [t.na, t.nb, t.nc] = normals as [V, V, V];
    t.value = corners.map((q, k) => {
      // Out from the crown's center (1 at its surface), and up its height.
      const e = len(local(q, center, radius));
      const rim = smooth01((e - 0.45) / 0.6);
      const top = 0.5 + 0.5 * normals[k]![1];
      return Math.min(1, Math.max(0, 0.65 * rim + 0.35 * top));
    }) as [number, number, number];
  }
  return kept;
}

/**
 * The soft forms of a triangle list (WP-2.55b): smooth normals with creases and the occlusion
 * averaged with them, the per-vertex color with smooth schemes and gradients, and the kit's
 * face coordinates. `normals` are the face normals, `color` and `ao` the flat build's.
 */
function softForms(
  spec: ModelSpec,
  tris: Tri[],
  normals: V[],
  color: Float32Array,
  ao: Float32Array,
  material: Uint8Array,
  scheme: PatchScheme | undefined,
  seed: number,
): { soft: Float32Array; tint: Float32Array; paint: Float32Array } {
  const count = tris.length;
  const soft = new Float32Array(count * 12);
  const tint = new Float32Array(count * 9);
  const paint = new Float32Array(count * 9);
  const corner = (c: number): V => {
    const t = tris[(c / 3) | 0]!;
    const k = c % 3;
    return k === 0 ? t.a : k === 1 ? t.b : t.c;
  };
  // Corners by part and position (to 0.1 mm).
  const at = new Map<string, number[]>();
  for (let c = 0; c < count * 3; c++) {
    const v = corner(c);
    const key = `${tris[(c / 3) | 0]!.part}:${Math.round(v[0] * 1e4)},${Math.round(v[1] * 1e4)},${Math.round(v[2] * 1e4)}`;
    let g = at.get(key);
    if (!g) at.set(key, (g = []));
    g.push(c);
  }
  for (const g of at.values())
    for (const c of g) {
      const i = (c / 3) | 0;
      const t = tris[i]!;
      const k = c % 3;
      if (t.na) {
        // Trunks and crown lumps: their own normals and occlusion.
        soft.set([...[t.na, t.nb!, t.nc!][k]!, ao[c]!], c * 4);
        continue;
      }
      const own = normals[i]!;
      const seen: V[] = [];
      const sum: V = [0, 0, 0];
      let occ = 0;
      let m = 0;
      for (const d of g) {
        const j = (d / 3) | 0;
        if (tris[j]!.na) continue;
        const nj = normals[j]!;
        if (dot(nj, own) < t.crease) continue;
        occ += ao[d]!;
        m++;
        // Coplanar triangles of one face count once.
        if (seen.some((q) => dot(q, nj) > 0.9999)) continue;
        seen.push(nj);
        sum[0] += nj[0];
        sum[1] += nj[1];
        sum[2] += nj[2];
      }
      const n = len(sum) < 0.2 ? own : norm(sum);
      soft.set([n[0], n[1], n[2], m ? occ / m : ao[c]!], c * 4);
    }
  // The gradient's span per part and group: the lowest and highest point.
  const graded = GRADED_CLASSES.has(spec.class);
  const range = new Map<string, [number, number]>();
  if (graded)
    for (const t of tris) {
      const key = `${t.part}:${t.group}`;
      const r = range.get(key) ?? [Infinity, -Infinity];
      for (const v of [t.a, t.b, t.c]) {
        r[0] = Math.min(r[0], v[1]);
        r[1] = Math.max(r[1], v[1]);
      }
      range.set(key, r);
    }
  const uv = new Float32Array(6);
  tris.forEach((t, i) => {
    const patch = groupHex(spec.groups, t.group) === 'patch' && scheme !== undefined;
    const r = graded ? range.get(`${t.part}:${t.group}`)! : null;
    faceUv(t.a, t.b, t.c, [0, 1, 0], [1, 0, 0], [0, 0, 1], uv, 0);
    [t.a, t.b, t.c].forEach((v, k) => {
      const c = i * 3 + k;
      const base: V = patch
        ? smoothPatchColor(scheme, v, normals[i]!, seed)
        : [color[c * 3]!, color[c * 3 + 1]!, color[c * 3 + 2]!];
      let g = 1;
      if (r && r[1] - r[0] > 0.05) g = 1 + GRADIENT.span * ((v[1] - r[0]) / (r[1] - r[0]) - 0.5);
      tint.set([base[0] * g, base[1] * g, base[2] * g], c * 3);
      paint.set([uv[k * 2]!, uv[k * 2 + 1]!, material[i]!], c * 3);
    });
  });
  return { soft, tint, paint };
}

/** Colors, occlusion, the soft forms and emissives of a triangle list. */
function finish(spec: ModelSpec, tris: Tri[], options: BuildOptions): BuiltModel {
  const count = tris.length;
  const position = new Float32Array(count * 9);
  const normal = new Float32Array(count * 9);
  const color = new Float32Array(count * 9);
  const groupIndex = new Uint16Array(count);
  const material = new Uint8Array(count);
  const groupNames: string[] = [];
  const schemeId = options.scheme ?? spec.scheme;
  const scheme = schemeId ? SCHEMES[schemeId] : undefined;
  const seed = stringSeed(spec.id);
  const min: V = [Infinity, Infinity, Infinity];
  const max: V = [-Infinity, -Infinity, -Infinity];
  const normals: V[] = [];
  // A painterly crown's colors by value: core, (the part's own), rim.
  const core = spec.crown ? hexToLinear(hexOf(spec.groups, spec.crown.core)) : null;
  const rim = spec.crown ? hexToLinear(hexOf(spec.groups, spec.crown.rim)) : null;
  const ramp = (mid: Vec3, t: number): Vec3 => {
    if (!core || !rim) return mid;
    const [a, b, f] = t < 0.5 ? [core, mid, t * 2] : [mid, rim, t * 2 - 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  };
  tris.forEach((t, i) => {
    const n = norm(cross(sub(t.b, t.a), sub(t.c, t.a)));
    normals.push(n);
    const center = scale(add(add(t.a, t.b), t.c), 1 / 3);
    const hex = groupHex(spec.groups, t.group);
    const rgb = hexToLinear(
      hex === 'patch' && scheme
        ? patchColor(scheme, center, n, seed)
        : hex === 'patch'
          ? '#FF00FF'
          : hex,
    );
    let g = groupNames.indexOf(t.group);
    if (g < 0) g = groupNames.push(t.group) - 1;
    groupIndex[i] = g;
    material[i] = materialOfColor(spec.groups[t.group] ?? t.group, schemeId);
    const vn = t.na ? [t.na, t.nb!, t.nc!] : [n, n, n];
    [t.a, t.b, t.c].forEach((v, k) => {
      position.set(v, i * 9 + k * 3);
      normal.set(vn[k]!, i * 9 + k * 3);
      color.set(t.value ? ramp(rgb, t.value[k]!) : rgb, i * 9 + k * 3);
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, v[a]!);
        max[a] = Math.max(max[a]!, v[a]!);
      }
    });
  });
  const size = count ? len(sub(max, min)) : 1;
  const ground =
    spec.ground ??
    (spec.class === 'building' ||
      spec.class === 'tree' ||
      spec.class === 'cover' ||
      spec.class === 'floor');
  // Ground cover darkens over most of its own height, so a tuft is dark at its base and
  // light at its tips; everything else over the lowest 2.5 m.
  const groundReach =
    spec.class === 'cover' || spec.class === 'floor'
      ? Math.min(2.5, Math.max(0.05, 0.8 * max[1]))
      : 2.5;
  // The forest floor's pieces take the ground's term alone (WP-2.231a): their lumps shade round
  // under the objects' shadow, and rays over a thousand triangles would hold a frame up.
  const plain = options.noAo || spec.class === 'floor';
  const ao = plain
    ? new Float32Array(count * 3).fill(1)
    : bakeAo(tris, normals, size / 4, ground, groundReach);
  // Soft parts and trunks shade round: occlusion from the ground alone, the same at a shared
  // vertex, so no facet shows (their value carries the crown's depth).
  if (!options.noAo)
    tris.forEach((t, i) => {
      if (!t.na && spec.class !== 'floor') return;
      [t.a, t.b, t.c].forEach((v, k) => {
        const g = smooth01(Math.max(0, v[1]) / groundReach);
        ao[i * 3 + k] = ground ? 0.7 + 0.3 * g : 1;
      });
    });
  const { soft, tint, paint } = softForms(spec, tris, normals, color, ao, material, scheme, seed);
  const emissives: Emissive[] = [];
  for (const e of spec.emissives ?? []) {
    const c = hexToLinear(EMISSIVE_COLORS[e.kind]!);
    emissives.push({ kind: e.kind, position: [...e.at], color: c });
    if (e.mirror)
      emissives.push({ kind: e.kind, position: [e.at[0], e.at[1], -e.at[2]], color: c });
  }
  return {
    id: spec.id,
    name: spec.name,
    class: spec.class,
    triangles: count,
    position,
    normal,
    color,
    ao,
    soft,
    tint,
    paint,
    material,
    group: groupIndex,
    groupNames,
    emissives,
    bounds: { min, max },
  };
}

/** True if a built model's triangle count is within its class's budget (Part I). */
export function withinBudget(m: BuiltModel): boolean {
  const [lo, hi] = MODEL_BUDGETS[m.class];
  return m.triangles >= lo && m.triangles <= hi;
}

// ---- Animated parts ----

export interface AnimatedPiece {
  model: BuiltModel;
  channel: AnimChannel;
  /** Hinge point and unit axis (model frame). */
  origin: Vec3;
  axis: Vec3;
  /** Full deflection (rad). */
  angle: number;
  /** +1 for the part as specified, −1 for its mirror image across z = 0. */
  side: 1 | -1;
}

export interface AnimatedModel {
  /** Everything that does not move, with the spec's emissives. */
  body: BuiltModel;
  pieces: AnimatedPiece[];
  /** The spec's rotors, in spec order. */
  rotors: BuiltRotor[];
}

/** The mirror image of a built model across z = 0 (orientation kept outward). */
function mirrorModel(m: BuiltModel): BuiltModel {
  const flip = (a: Float32Array) => {
    const o = new Float32Array(a.length);
    for (let t = 0; t < a.length; t += 9) {
      // Swap the second and third vertex, negating z.
      for (const [dst, src] of [
        [0, 0],
        [3, 6],
        [6, 3],
      ] as const) {
        o[t + dst] = a[t + src]!;
        o[t + dst + 1] = a[t + src + 1]!;
        o[t + dst + 2] = -a[t + src + 2]!;
      }
    }
    return o;
  };
  const swap = (a: Float32Array, k: number) => {
    const o = new Float32Array(a.length);
    for (let t = 0; t < a.length; t += 3 * k) {
      o.set(a.subarray(t, t + k), t);
      o.set(a.subarray(t + 2 * k, t + 3 * k), t + k);
      o.set(a.subarray(t + k, t + 2 * k), t + 2 * k);
    }
    return o;
  };
  // The soft normals and occlusion (four per vertex): the second and third vertex swapped, z
  // negated.
  const flipSoft = (a: Float32Array) => {
    const o = new Float32Array(a.length);
    for (let t = 0; t < a.length; t += 12)
      for (const [dst, src] of [
        [0, 0],
        [4, 8],
        [8, 4],
      ] as const) {
        o[t + dst] = a[t + src]!;
        o[t + dst + 1] = a[t + src + 1]!;
        o[t + dst + 2] = -a[t + src + 2]!;
        o[t + dst + 3] = a[t + src + 3]!;
      }
    return o;
  };
  // The face's coordinates (three per vertex): swapped, and u negated (the mirror runs the face
  // the other way across).
  const mirrorPaint = (a: Float32Array) => {
    const o = swap(a, 3);
    for (let i = 0; i < o.length; i += 3) o[i] = -o[i]!;
    return o;
  };
  return {
    ...m,
    position: flip(m.position),
    normal: flip(m.normal),
    soft: flipSoft(m.soft),
    color: swap(m.color, 3),
    tint: swap(m.tint, 3),
    paint: mirrorPaint(m.paint),
    ao: swap(m.ao, 1),
    bounds: {
      min: [m.bounds.min[0], m.bounds.min[1], -m.bounds.max[2]],
      max: [m.bounds.max[0], m.bounds.max[1], -m.bounds.min[2]],
    },
  };
}

/**
 * Builds a spec as a static body plus one piece per animated part (and per mirror
 * image), each with its hinge, and its rotors, for an animated view. The
 * pieces and the rotors' hubs and blades together with the body hold the same
 * triangles as `buildModel(spec)`.
 */
export function buildAnimatedModel(spec: ModelSpec, options: BuildOptions = {}): AnimatedModel {
  const body = buildModel(
    { ...spec, parts: spec.parts.filter((p) => !p.anim), rotors: undefined },
    options,
  );
  const pieces: AnimatedPiece[] = [];
  for (const p of spec.parts) {
    if (!p.anim) continue;
    const m = buildModel({ ...spec, parts: [{ ...p, mirror: false }], emissives: [] }, options);
    const [a, b] = p.anim.hinge;
    const axis = norm(sub(b, a));
    const angle = (p.anim.angle * Math.PI) / 180;
    pieces.push({ model: m, channel: p.anim.channel, origin: [...a], axis, angle, side: 1 });
    if (p.mirror) {
      pieces.push({
        model: mirrorModel(m),
        channel: p.anim.channel,
        origin: [a[0], a[1], -a[2]],
        axis: [axis[0], axis[1], -axis[2]],
        angle,
        side: -1,
      });
    }
  }
  return { body, pieces, rotors: buildRotors(spec, options) };
}

// ---- Rotors ----

/** Hub radius of a rotor (m). */
export function rotorHubRadius(r: RotorSpec): number {
  return Math.max(0.8 * r.chord, 0.06 * r.radius);
}

/**
 * A rotor's frame: the unit spin axis, `u` along the first blade at azimuth 0 (aft,
 * projected into the rotor's plane; down if the axis runs fore and aft) and
 * `v` = axis × u, a quarter turn on in the right-handed sense.
 */
export function rotorFrame(r: RotorSpec): { axis: Vec3; u: Vec3; v: Vec3 } {
  const axis = norm(r.axis ?? [0, 1, 0]);
  const flat = (d: V) => sub(d, scale(axis, dot(d, axis)));
  let u = flat([-1, 0, 0]);
  if (len(u) < 0.1) u = flat([0, -1, 0]);
  u = norm(u);
  return { axis, u, v: cross(axis, u) };
}

/** Blade thickness along the axis (m): thick enough not to vanish edge on. */
const bladeThickness = (r: RotorSpec) => Math.max(0.04, 0.12 * r.chord);

function rotorHub(s: Sink, r: RotorSpec): void {
  const { axis } = rotorFrame(r);
  const h = Math.max(0.12, 3 * bladeThickness(r));
  cylinder(s, {
    type: 'cylinder',
    group: r.group,
    from: add(r.hub, scale(axis, -h / 2)),
    to: add(r.hub, scale(axis, h / 2)),
    radius: rotorHubRadius(r),
    sides: 6,
  });
}

/** Plank blades at azimuth 0, spaced in the direction of rotation from `u`. */
function rotorBlades(s: Sink, r: RotorSpec): void {
  const { axis, u, v } = rotorFrame(r);
  const t = bladeThickness(r) / 2;
  const r0 = 0.6 * rotorHubRadius(r);
  for (let k = 0; k < r.blades; k++) {
    const a = (r.direction * 2 * Math.PI * k) / r.blades;
    const d = add(scale(u, Math.cos(a)), scale(v, Math.sin(a)));
    const w = scale(cross(axis, d), r.chord / 2);
    const end = (rad: number): V[] => {
      const c = add(r.hub, scale(d, rad));
      return [
        add(add(c, w), scale(axis, t)),
        add(sub(c, w), scale(axis, t)),
        sub(sub(c, w), scale(axis, t)),
        sub(add(c, w), scale(axis, t)),
      ];
    };
    ringStack(s, [end(r0), end(r.radius)], r.group, add(r.hub, scale(d, (r0 + r.radius) / 2)));
  }
}

/**
 * The disc's bands (fractions of the radius, alpha): a fan and two rings of falling
 * opacity, then a faint tip ring a little stronger than the band inside it.
 */
export const DISC_BANDS: readonly (readonly [number, number, number])[] = [
  [0, 0.45, 0.42],
  [0.45, 0.75, 0.3],
  [0.75, 0.94, 0.19],
  [0.94, 1, 0.32],
];

/** Alpha of the disc's rim, the tip path seen edge on. */
export const DISC_RIM_ALPHA = 0.26;

/** A rotor's translucent disc (model frame), one alpha per face. */
export interface RotorDisc {
  triangles: number;
  position: Float32Array;
  /** The spin axis at every vertex of the bands, outward on the rim. */
  normal: Float32Array;
  /** Linear rgb. */
  color: Float32Array;
  alpha: Float32Array;
}

export interface BuiltRotor {
  /** Hub center and unit spin axis (model frame). */
  hub: Vec3;
  axis: Vec3;
  direction: 1 | -1;
  radius: number;
  /** The hub, which stays visible while the rotor spins (model frame). */
  hubModel: BuiltModel;
  /** The blades at azimuth 0 (model frame). */
  blades: BuiltModel;
  disc: RotorDisc;
}

function rotorDisc(spec: ModelSpec, r: RotorSpec, scheme: PatchScheme | undefined): RotorDisc {
  const { axis, u, v } = rotorFrame(r);
  const sides = r.radius >= 2 ? 24 : 12;
  const hex = groupHex(spec.groups, r.disc ?? r.group);
  const rgb = hexToLinear(hex === 'patch' ? (scheme?.colors[0] ?? '#FF00FF') : hex);
  const at = (rad: number, k: number): V => {
    const a = (2 * Math.PI * k) / sides;
    return add(r.hub, scale(add(scale(u, Math.cos(a)), scale(v, Math.sin(a))), rad * r.radius));
  };
  const tris: [V, V, V, number, V][] = [];
  for (const [r0, r1, alpha] of DISC_BANDS) {
    for (let k = 0; k < sides; k++) {
      // Counterclockwise about the axis, so faces point along it.
      if (r0 === 0) tris.push([r.hub, at(r1, k), at(r1, k + 1), alpha, axis]);
      else {
        tris.push([at(r0, k), at(r1, k), at(r1, k + 1), alpha, axis]);
        tris.push([at(r0, k), at(r1, k + 1), at(r0, k + 1), alpha, axis]);
      }
    }
  }
  // The tip path's rim: a short band across the disc's plane, so a disc seen edge on
  // still shows as a line.
  const h = scale(axis, Math.max(0.03, bladeThickness(r)));
  for (let k = 0; k < sides; k++) {
    const p0 = at(1, k);
    const p1 = at(1, k + 1);
    const out = norm(sub(scale(add(p0, p1), 0.5), r.hub));
    const [a, b, c, d] = [sub(p0, h), sub(p1, h), add(p1, h), add(p0, h)];
    tris.push([a, b, c, DISC_RIM_ALPHA, out], [a, c, d, DISC_RIM_ALPHA, out]);
  }
  const n = tris.length;
  const position = new Float32Array(n * 9);
  const normal = new Float32Array(n * 9);
  const color = new Float32Array(n * 9);
  const alpha = new Float32Array(n * 3);
  tris.forEach(([a, b, c, al, nrm], i) => {
    [a, b, c].forEach((p, k) => {
      position.set(p, i * 9 + k * 3);
      normal.set(nrm, i * 9 + k * 3);
      color.set(rgb, i * 9 + k * 3);
      alpha[i * 3 + k] = al;
    });
  });
  return { triangles: n, position, normal, color, alpha };
}

/** Builds a spec's rotors for the flown view: hub, blades and disc, in spec order. */
export function buildRotors(spec: ModelSpec, options: BuildOptions = {}): BuiltRotor[] {
  const schemeId = options.scheme ?? spec.scheme;
  const scheme = schemeId ? SCHEMES[schemeId] : undefined;
  const piece = (r: RotorSpec, emit: (s: Sink, r: RotorSpec) => void) => {
    const sink = new Sink();
    emit(sink, r);
    return finish({ ...spec, emissives: [] }, sink.tris, options);
  };
  return (spec.rotors ?? []).map((r) => ({
    hub: [...r.hub],
    axis: rotorFrame(r).axis,
    direction: r.direction,
    radius: r.radius,
    hubModel: piece(r, rotorHub),
    blades: piece(r, rotorBlades),
    disc: rotorDisc(spec, r, scheme),
  }));
}
