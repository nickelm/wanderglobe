/**
 * Makes meshes from the specs of our own rigid parts (`spec.ts`): each piece becomes a closed
 * solid of triangles with a place on the painted sheet (`specTexture.ts`) at every corner, then
 * is stretched, turned, moved, mirrored and repeated. Level 1 is built from the same spec with
 * fewer sides, straight curves and no bevels, not cut down from level 0.
 */
import type {
  Outline,
  PartSpec,
  Piece,
  Profile,
  Shape,
  SpecLibrary,
  SpecStation,
  Vec3,
} from './spec';
import { finishMesh } from './rigidMesh';
import type { Corner, RigidGeometry, Soup } from './rigidMesh';
import { stripOf, stripUv } from './specTexture';

type Vec2 = [number, number];
const RAD = Math.PI / 180;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** A corner before it is placed on the sheet: a position, meters along the grain, and the tone. */
interface RawCorner {
  p: Vec3;
  along: number;
  tone: number;
}
type RawTri = [RawCorner, RawCorner, RawCorner];

/** A small, repeatable number in 0..1 from a few integers. */
function hash(...n: number[]): number {
  let h = 0x811c9dc5;
  for (const x of n) {
    h = Math.imul(h ^ (x | 0), 0x01000193);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
  }
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// --- Outlines -----------------------------------------------------------------------------

interface OutlinePoint {
  p: Vec2;
  /** The spec's own point it came from. */
  from: number;
}

/** The points of an outline, counterclockwise, with its round corners cut into steps. */
function outlinePoints(outline: Exclude<Outline, string>, level: number): OutlinePoint[] {
  let out: OutlinePoint[] = [];
  if ('circle' in outline) {
    const n = level === 0 ? outline.sides : Math.max(5, Math.round(outline.sides / 2));
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * 2 * Math.PI;
      out.push({ p: [outline.circle * Math.cos(a), outline.circle * Math.sin(a)], from: i });
    }
  } else if ('rect' in outline) {
    const [w, h] = [outline.rect[0] / 2, outline.rect[1] / 2];
    const c = outline.corner ?? 0;
    const corners: Vec2[] =
      c > 0 && level === 0
        ? [
            [w - c, -h],
            [w, -h + c],
            [w, h - c],
            [w - c, h],
            [-w + c, h],
            [-w, h - c],
            [-w, -h + c],
            [-w + c, -h],
          ]
        : [
            [w, -h],
            [w, h],
            [-w, h],
            [-w, -h],
          ];
    out = corners.map((p, from) => ({ p, from }));
  } else {
    const n = outline.length;
    outline.forEach((q, i) => {
      const r = q[2] ?? 0;
      const here: Vec2 = [q[0], q[1]];
      if (r <= 0) return void out.push({ p: here, from: i });
      const a = outline[(i + n - 1) % n];
      const b = outline[(i + 1) % n];
      const ua = unit([a[0] - here[0], a[1] - here[1]]);
      const ub = unit([b[0] - here[0], b[1] - here[1]]);
      const half = Math.acos(clamp(ua[0] * ub[0] + ua[1] * ub[1], -1, 1)) / 2;
      const reach = Math.min(
        r / Math.tan(half),
        0.49 * Math.hypot(a[0] - here[0], a[1] - here[1]),
        0.49 * Math.hypot(b[0] - here[0], b[1] - here[1]),
      );
      const s: Vec2 = [here[0] + ua[0] * reach, here[1] + ua[1] * reach];
      const e: Vec2 = [here[0] + ub[0] * reach, here[1] + ub[1] * reach];
      const turn = Math.PI - 2 * half;
      const steps = Math.max(1, Math.round(turn / ((level === 0 ? 24 : 50) * RAD)));
      for (let k = 0; k <= steps; k++) {
        // A quadratic through the corner is near enough to an arc.
        const t = k / steps;
        const w = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
        out.push({
          p: [
            w[0] * s[0] + w[1] * here[0] + w[2] * e[0],
            w[0] * s[1] + w[1] * here[1] + w[2] * e[1],
          ],
          from: i,
        });
      }
    });
  }
  if (area(out.map((q) => q.p)) < 0) out.reverse();
  return level === 0 || 'circle' in outline ? out : fewerPoints(out);
}

/** Leaves out the points an outline hardly bends at. */
function fewerPoints(ps: OutlinePoint[]): OutlinePoint[] {
  const keep = [...ps];
  const size = Math.sqrt(Math.abs(area(ps.map((q) => q.p))));
  while (keep.length > 4) {
    let best = -1;
    let least = size * 0.075;
    keep.forEach(({ p }, i) => {
      const a = keep[(i + keep.length - 1) % keep.length].p;
      const b = keep[(i + 1) % keep.length].p;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const off = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
      if (off < least) {
        least = off;
        best = i;
      }
    });
    if (best < 0) break;
    keep.splice(best, 1);
  }
  return keep;
}

const unit = (v: Vec2): Vec2 => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};
function area(ps: readonly Vec2[]): number {
  let s = 0;
  ps.forEach((p, i) => {
    const q = ps[(i + 1) % ps.length];
    s += p[0] * q[1] - q[0] * p[1];
  });
  return s / 2;
}

/** Splits the edges longer than `cut`. */
function splitEdges(ps: OutlinePoint[], cut: number | undefined): OutlinePoint[] {
  if (!cut) return ps;
  return ps.flatMap((q, i) => {
    const next = ps[(i + 1) % ps.length];
    const n = Math.max(1, Math.round(Math.hypot(next.p[0] - q.p[0], next.p[1] - q.p[1]) / cut));
    return Array.from({ length: n }, (_, k): OutlinePoint => ({
      p: [lerp(q.p[0], next.p[0], k / n), lerp(q.p[1], next.p[1], k / n)],
      from: q.from,
    }));
  });
}

/** Moves each point of a counterclockwise outline inward by its own distance. */
function inset(ps: readonly Vec2[], by: (i: number) => number): Vec2[] {
  const n = ps.length;
  return ps.map((p, i) => {
    const a = ps[(i + n - 1) % n];
    const b = ps[(i + 1) % n];
    const ea = unit([p[0] - a[0], p[1] - a[1]]);
    const eb = unit([b[0] - p[0], b[1] - p[1]]);
    // The inward normals of both edges, and the point where the moved edges meet.
    const m: Vec2 = [-ea[1] - eb[1], ea[0] + eb[0]];
    const l = Math.max(0.35, (m[0] * m[0] + m[1] * m[1]) / 2);
    return [p[0] + (m[0] / l) * by(i), p[1] + (m[1] / l) * by(i)];
  });
}

/** Cuts a polygon by a half plane: keeps a·x ≤ c for sign 1, ≥ for −1. */
function clipA(ps: OutlinePoint[], c: number, sign: 1 | -1): OutlinePoint[] {
  const out: OutlinePoint[] = [];
  ps.forEach((q, i) => {
    const r = ps[(i + 1) % ps.length];
    const dq = sign * (q.p[0] - c);
    const dr = sign * (r.p[0] - c);
    if (dq <= 0) out.push(q);
    if ((dq < 0 && dr > 0) || (dq > 0 && dr < 0)) {
      const t = dq / (dq - dr);
      out.push({ p: [c, lerp(q.p[1], r.p[1], t)], from: q.from });
    }
  });
  return out;
}

/** Triangulates a simple counterclockwise polygon, always cutting the best-shaped ear. */
export function triangulate(ps: readonly Vec2[]): [number, number, number][] {
  const left = ps.map((_, i) => i);
  const out: [number, number, number][] = [];
  const cross = (a: Vec2, b: Vec2, c: Vec2) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  while (left.length > 3) {
    let best = -1;
    let bestScore = -Infinity;
    for (let k = 0; k < left.length; k++) {
      const [ia, ib, ic] = [
        left[(k + left.length - 1) % left.length],
        left[k],
        left[(k + 1) % left.length],
      ];
      const [a, b, c] = [ps[ia], ps[ib], ps[ic]];
      const s = cross(a, b, c);
      if (s <= 1e-12) continue;
      const inside = left.some(
        (i) =>
          i !== ia &&
          i !== ib &&
          i !== ic &&
          cross(a, b, ps[i]) >= -1e-12 &&
          cross(b, c, ps[i]) >= -1e-12 &&
          cross(c, a, ps[i]) >= -1e-12,
      );
      if (inside) continue;
      const long = Math.max(
        Math.hypot(a[0] - b[0], a[1] - b[1]),
        Math.hypot(b[0] - c[0], b[1] - c[1]),
        Math.hypot(c[0] - a[0], c[1] - a[1]),
      );
      const score = s / (long * long);
      if (score > bestScore + 1e-9) {
        bestScore = score;
        best = k;
      }
    }
    if (best < 0) best = 0;
    const n = left.length;
    out.push([left[(best + n - 1) % n], left[best], left[(best + 1) % n]]);
    left.splice(best, 1);
  }
  out.push([left[0], left[1], left[2]]);
  return out;
}

// --- Pieces ---------------------------------------------------------------------------------

/** Quads between two rings of corners of one length, closed around. */
function band(out: RawTri[], a: readonly RawCorner[], b: readonly RawCorner[]) {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    out.push([a[i], a[j], b[j]], [a[i], b[j], b[i]]);
  }
}

/** The way round a ring, run out and back, so that the paint meets itself without a seam. */
const outAndBack = (along: number, round: number) => Math.min(along, round - along);

interface ProfilePoint {
  /** Place in the unit section: z (the edge way) and x, −1..1. */
  z: number;
  x: number;
  tone: number;
}

const quarter = (points: ProfilePoint[]): ProfilePoint[] => {
  // From +z round over +x to −z and back, the given quarter mirrored twice.
  const back = points
    .filter((p) => p.z > 0)
    .reverse()
    .map((p) => ({ ...p, z: -p.z }));
  const half = [...points, ...back];
  const other = half
    .filter((p) => p.x > 0)
    .reverse()
    .map((p) => ({ ...p, x: -p.x }));
  return [...half, ...other];
};

function profilePoints(
  profile: Profile,
  sides: number,
  level: number,
  groove: number,
): ProfilePoint[] {
  switch (profile) {
    case 'ridge':
      return level === 0
        ? quarter([
            { z: 1, x: 0, tone: 1 },
            { z: 0.66, x: 0.55, tone: 0.66 },
            { z: 0.06, x: 1, tone: 0.95 },
          ])
        : quarter([
            { z: 1, x: 0, tone: 1 },
            { z: 0, x: 1, tone: 0.5 },
          ]);
    case 'fuller':
      return level === 0
        ? quarter([
            { z: 1, x: 0, tone: 1 },
            { z: 0.68, x: 0.75, tone: 0.7 },
            { z: 0.32, x: lerp(0.94, 1, groove), tone: lerp(0.78, 0.92, groove) },
            { z: 0.15, x: lerp(1, 0.45, groove), tone: lerp(0.94, 0.12, groove) },
          ])
        : quarter([
            { z: 1, x: 0, tone: 1 },
            { z: 0.3, x: 1, tone: 0.4 },
          ]);
    case 'single': {
      const half: ProfilePoint[] =
        level === 0
          ? [
              { z: 1, x: 0, tone: 1 },
              { z: 0.45, x: 0.62, tone: 0.66 },
              { z: -0.78, x: 1, tone: 0.34 },
              { z: -1, x: 0.7, tone: 0.92 },
            ]
          : [
              { z: 1, x: 0, tone: 1 },
              { z: -1, x: 1, tone: 0.4 },
            ];
      return [
        ...half,
        ...half
          .slice(1)
          .reverse()
          .map((p) => ({ ...p, x: -p.x })),
      ];
    }
    case 'square': {
      const e = 0.74;
      // Eight sides leave out the middles of the flats, for what is small.
      if (level === 0 && sides === 8)
        return quarter([
          { z: 1, x: e, tone: 0.62 },
          { z: e, x: 1, tone: 0.9 },
        ]);
      return level === 0
        ? quarter([
            { z: 1, x: 0, tone: 0.42 },
            { z: 1, x: e, tone: 0.82 },
            { z: e, x: 1, tone: 0.96 },
            { z: 0, x: 1, tone: 0.42 },
          ])
        : quarter([{ z: 0.92, x: 0.92, tone: 0.6 }]);
    }
    case 'round': {
      const n = level === 0 ? sides : Math.max(4, Math.ceil(sides / 2));
      return Array.from({ length: n }, (_, i) => {
        const a = ((i + 0.5) / n) * 2 * Math.PI;
        return { z: Math.cos(a), x: Math.sin(a), tone: 0.5 + 0.32 * Math.sin(a * 2 + 0.6) };
      });
    }
  }
}

interface Station extends Required<SpecStation> {
  /** Meters along the curve. */
  s: number;
  tone: number;
}

/** Leaves out the stations of the coarse level that lie near the straight way past them. */
function fewerStations(list: Required<SpecStation>[]): Required<SpecStation>[] {
  if (list.length < 3) return list;
  const [a, b] = [list[0], list[list.length - 1]];
  const way = list.map((_, i) =>
    list.slice(1, i + 1).reduce((s, q, k) => {
      const p = list[k];
      return s + Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    }, 0),
  );
  let [worst, at] = [0.0045, 0];
  for (let i = 1; i < list.length - 1; i++) {
    const t = way[i] / (way[list.length - 1] || 1);
    const off = (k: 'x' | 'y' | 'z' | 'w' | 'd') => list[i][k] - lerp(a[k], b[k], t);
    const far = Math.max(
      Math.hypot(off('x'), off('y'), off('z')),
      Math.hypot(off('w'), off('d')) / 2,
    );
    if (far > worst) [worst, at] = [far, i];
  }
  if (at === 0) return [a, b];
  return [...fewerStations(list.slice(0, at + 1)).slice(0, -1), ...fewerStations(list.slice(at))];
}

function stations(piece: Extract<Piece, { type: 'loft' }>, level: number): Station[] {
  const from = piece.stations.map((s) => ({ x: 0, z: 0, twist: 0, groove: 1, ...s }));
  const steps = level === 0 ? (piece.smooth ?? 1) : (piece.smooth ?? 1) > 3 ? 2 : 1;
  const keys = ['y', 'w', 'd', 'x', 'z', 'twist', 'groove'] as const;
  let list: Required<SpecStation>[] = [];
  for (let i = 0; i < from.length - 1; i++) {
    const [p0, p1, p2, p3] = [
      from[Math.max(0, i - 1)],
      from[i],
      from[i + 1],
      from[Math.min(from.length - 1, i + 2)],
    ];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      list.push(
        Object.fromEntries(
          keys.map((key) => {
            const [a, b, c, d] = [p0[key], p1[key], p2[key], p3[key]];
            const v =
              0.5 *
              (2 * b +
                (c - a) * t +
                (2 * a - 5 * b + 4 * c - d) * t * t +
                (3 * b - a - 3 * c + d) * t ** 3);
            return [key, key === 'w' || key === 'd' ? Math.max(0, v) : v];
          }),
        ) as unknown as Required<SpecStation>,
      );
    }
  }
  list.push(from[from.length - 1]);
  if (level > 0) list = fewerStations(list);
  let tones = list.map(() => 0);
  if (piece.ribs && level === 0) {
    const { count, height } = piece.ribs;
    const total = list.length - 1;
    const at = (u: number) => {
      const i = Math.min(total - 1, Math.floor(u * total));
      const t = u * total - i;
      return Object.fromEntries(
        keys.map((k) => [k, lerp(list[i][k], list[i + 1][k], t)]),
      ) as unknown as Required<SpecStation>;
    };
    const ribbed: Required<SpecStation>[] = [];
    const ribTones: number[] = [];
    for (let i = 0; i <= count * 2; i++) {
      const s = at(i / (count * 2));
      const up = i % 2 === 1 ? height : 0;
      ribbed.push({ ...s, w: s.w + 2 * up, d: s.d + 2 * up });
      ribTones.push(i % 2 === 1 ? 0.12 : -0.12);
    }
    list = ribbed;
    tones = ribTones;
  }
  let s = 0;
  return list.map((q, i) => {
    if (i > 0) {
      const p = list[i - 1];
      s += Math.hypot(q.y - p.y, q.x - p.x, q.z - p.z);
    }
    return { ...q, s, tone: tones[i] };
  });
}

function loft(piece: Extract<Piece, { type: 'loft' }>, level: number): RawTri[] {
  const list = stations(piece, level);
  const wrapped = piece.look === 'wrap';
  const sections = list.map((st) =>
    profilePoints(piece.profile, piece.sides ?? 12, level, st.groove),
  );
  // The section's own axes, carried along the curve without twisting: W starts at +z, D at +x.
  let w: Vec3 = [0, 0, 1];
  let d: Vec3 = [1, 0, 0];
  let before: Vec3 = [0, 1, 0];
  const rings: RawCorner[][] = [];
  list.forEach((st, i) => {
    if (!piece.level) {
      const a = list[Math.max(0, i - 1)];
      const b = list[Math.min(list.length - 1, i + 1)];
      const t = norm([b.x - a.x, b.y - a.y, b.z - a.z]);
      w = carry(w, before, t);
      d = carry(d, before, t);
      before = t;
    }
    const c = Math.cos(st.twist * RAD);
    const s = Math.sin(st.twist * RAD);
    rings.push(
      sections[i].map((q, k, profile) => {
        const pw = (q.z * st.w) / 2;
        const pd = (q.x * st.d) / 2;
        const [ww, dd] = [pw * c - pd * s, pw * s + pd * c];
        return {
          p: [
            st.x + w[0] * ww + d[0] * dd,
            st.y + w[1] * ww + d[1] * dd,
            st.z + w[2] * ww + d[2] * dd,
          ],
          along: st.s,
          tone: wrapped ? k / profile.length : clamp(q.tone + st.tone, 0, 1),
        };
      }),
    );
  });
  const out: RawTri[] = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    const [a, b] = [rings[i], rings[i + 1]];
    for (let k = 0; k < a.length; k++) {
      const j = (k + 1) % a.length;
      const last = wrapped && j === 0;
      const aj = last ? { ...a[j], tone: 1 } : a[j];
      const bj = last ? { ...b[j], tone: 1 } : b[j];
      out.push([a[k], aj, bj], [a[k], bj, b[k]]);
    }
  }
  cap(out, rings[0], true);
  cap(out, rings[rings.length - 1], false);
  return out;
}

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Turns `v` by the smallest turn that takes direction `a` to `b`. */
function carry(v: Vec3, a: Vec3, b: Vec3): Vec3 {
  const k = cross3(a, b);
  const c = dot3(a, b);
  if (c < -0.999) return v;
  const kv = cross3(k, v);
  const f = dot3(k, v) / (1 + c);
  return [v[0] * c + kv[0] + k[0] * f, v[1] * c + kv[1] + k[1] * f, v[2] * c + kv[2] + k[2] * f];
}

/** Closes a ring with a fan round its middle; nothing where it is a point. */
function cap(out: RawTri[], ring: readonly RawCorner[], back: boolean): void {
  const n = ring.length;
  const mid = [0, 1, 2].map((k) => ring.reduce((s, c) => s + c.p[k], 0) / n) as Vec3;
  const size = Math.max(...ring.map((c) => Math.hypot(...sub3(c.p, mid))));
  if (size < 1e-6) return;
  // Paint it flat: the first corner's direction is the grain.
  const u = norm(sub3(ring[0].p, mid));
  const flat = ring.map((c): RawCorner => {
    const v = sub3(c.p, mid);
    const a = dot3(v, u);
    const b = Math.sqrt(Math.max(0, dot3(v, v) - a * a));
    return { p: c.p, along: a, tone: 0.62 + (0.26 * b) / size };
  });
  if (n <= 5) {
    for (let i = 1; i + 1 < n; i++)
      out.push(back ? [flat[0], flat[i + 1], flat[i]] : [flat[0], flat[i], flat[i + 1]]);
    return;
  }
  const c: RawCorner = { p: mid, along: 0, tone: 0.45 };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    out.push(back ? [c, flat[j], flat[i]] : [c, flat[i], flat[j]]);
  }
}

/** How lit each point of a turned profile is: ridges toward 1, grooves toward 0. */
function convexity(points: readonly (readonly [number, number])[]): number[] {
  return points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return 0.6;
    const a = points[i - 1];
    const b = points[i + 1];
    const u = unit([p[0] - a[0], p[1] - a[1]]);
    const v = unit([b[0] - p[0], b[1] - p[1]]);
    // Going up the axis with the outside at larger radius, a left turn is a ridge.
    return clamp(0.5 + 0.75 * (u[0] * v[1] - u[1] * v[0]), 0.06, 0.95);
  });
}

function lathe(piece: Extract<Piece, { type: 'lathe' }>, level: number): RawTri[] {
  const n = level === 0 ? piece.sides : Math.max(4, Math.round(piece.sides / 2));
  const tones = convexity(piece.points);
  const thin =
    level === 0
      ? piece.points
      : coarsen(piece.points, 0.19 * Math.max(...piece.points.map((q) => q[0])));
  const round = 2 * Math.PI * Math.max(...piece.points.map((q) => q[0]));
  const rings = thin.map((pt) => {
    const tone = tones[piece.points.indexOf(pt)];
    return Array.from({ length: n }, (_, i): RawCorner => {
      const a = ((i + 0.5) / n) * 2 * Math.PI;
      return {
        p: [pt[0] * Math.sin(a), pt[1], pt[0] * Math.cos(a)],
        along: outAndBack((i / n) * round, round),
        tone,
      };
    });
  });
  const out: RawTri[] = [];
  for (let i = 0; i + 1 < rings.length; i++) band(out, rings[i], rings[i + 1]);
  cap(out, rings[0], true);
  cap(out, rings[rings.length - 1], false);
  return out;
}

/**
 * Leaves out the points of a profile that lie near the straight way past them, for the coarse
 * level. `near` is in meters; `reach` makes meters of what the points count across.
 */
function coarsen<P extends readonly [number, number]>(
  points: readonly P[],
  near: number,
  reach = 1,
): P[] {
  if (points.length < 3) return [...points];
  const [a, b] = [points[0], points[points.length - 1]];
  const [dx, dy] = [(b[0] - a[0]) * reach, b[1] - a[1]];
  let [worst, at] = [near, 0];
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = [(points[i][0] - a[0]) * reach, points[i][1] - a[1]];
    const t = clamp((px * dx + py * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const far = Math.hypot(px - t * dx, py - t * dy);
    if (far > worst) [worst, at] = [far, i];
  }
  if (at === 0) return [a, b];
  return [
    ...coarsen(points.slice(0, at + 1), near, reach).slice(0, -1),
    ...coarsen(points.slice(at), near, reach),
  ];
}

type PlateLike = Extract<Piece, { type: 'plate' | 'rings' }>;

function resolveShape(piece: PlateLike, shape: Shape | undefined, shapes: Record<string, Shape>) {
  if (typeof piece.outline !== 'string') return { outline: piece.outline, dome: piece.dome ?? 0 };
  const s = piece.outline === '@shape' ? shape : shapes[piece.outline];
  if (!s) throw new Error(`Specs: a piece asks for the shape "${piece.outline}" and has none`);
  return { outline: s.outline, dome: piece.dome ?? s.dome };
}

/** Lifts a plate's middle: a bowl over the outline's box. */
function domeOf(ps: readonly Vec2[], height: number): (p: Vec2) => number {
  if (height === 0) return () => 0;
  const box = [0, 1].map((k) => {
    const v = ps.map((p) => p[k]);
    const [lo, hi] = [Math.min(...v), Math.max(...v)];
    return { c: (lo + hi) / 2, h: (hi - lo) / 2 };
  });
  return (p) =>
    height *
    (1 - Math.min(1, ((p[0] - box[0].c) / box[0].h) ** 2 + ((p[1] - box[1].c) / box[1].h) ** 2));
}

const placed = (plane: 'edge' | 'face', p: Vec2, depth: number): Vec3 =>
  plane === 'edge' ? [depth, p[1], p[0]] : [p[0], p[1], depth];

function plate(
  piece: Extract<Piece, { type: 'plate' }>,
  level: number,
  shape: Shape | undefined,
  shapes: Record<string, Shape>,
): RawTri[] {
  const { outline, dome } = resolveShape(piece, shape, shapes);
  const whole = outlinePoints(outline, level);
  const lift =
    piece.drape && shape
      ? domeOf(
          outlinePoints(shape.outline, 0).map((q) => q.p),
          shape.dome,
        )
      : domeOf(
          whole.map((q) => q.p),
          dome,
        );
  const bevel = level === 0 ? (piece.bevel ?? 0) : 0;
  const sharp = piece.sharp;
  const isSharp = (q: OutlinePoint) =>
    sharp !== undefined && q.from >= sharp.from && q.from <= sharp.to;
  const thickness = (a: number): number => {
    const t = piece.thin;
    if (!t) return piece.thick;
    if (a <= t[0][0]) return t[0][1];
    for (let i = 1; i < t.length; i++)
      if (a <= t[i][0])
        return lerp(t[i - 1][1], t[i][1], (a - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
    return t[t.length - 1][1];
  };
  const boards: OutlinePoint[][] = [];
  const planks = level === 0 ? (piece.planks ?? 1) : Math.min(piece.planks ?? 1, 2);
  if (planks > 1) {
    const as = whole.map((q) => q.p[0]);
    const [lo, hi] = [Math.min(...as), Math.max(...as)];
    for (let k = 0; k < planks; k++) {
      // Boards of a little different width.
      const at = (i: number) =>
        lo +
        ((hi - lo) * (i + (i > 0 && i < planks ? 0.24 * (hash(i, planks) - 0.5) : 0))) / planks;
      let b = whole;
      if (k > 0) b = clipA(b, at(k), -1);
      if (k < planks - 1) b = clipA(b, at(k + 1), 1);
      boards.push(b);
    }
  } else boards.push(whole);

  const out: RawTri[] = [];
  boards.forEach((board, index) => {
    const cut = level === 0 ? piece.cut : piece.cut && piece.cut * 1.9;
    const ps = splitEdges(board, cut);
    const rim = ps.map((q) => q.p);
    const grind = (i: number) => (isSharp(ps[i]) ? sharp!.width * (level === 0 ? 1 : 0.8) : bevel);
    const inner = inset(rim, grind);
    const grain = piece.grain ?? 'b';
    const [g, a] = grain === 'b' ? [1, 0] : [0, 1];
    const vs = rim.map((p) => p[a]);
    const [lo, hi] = [Math.min(...vs), Math.max(...vs)];
    const shift = boards.length > 1 ? hash(index, 7) * 0.6 : 0;
    const flip = boards.length > 1 && hash(index, 9) > 0.5;
    const toneAt = (p: Vec2) => {
      const t = (p[a] - lo) / (hi - lo || 1);
      return 0.16 + 0.6 * (flip ? 1 - t : t);
    };
    const faceCorner = (p: Vec2, side: 1 | -1): RawCorner => ({
      p: placed(piece.plane, p, lift(p) + (side * thickness(p[0])) / 2),
      along: p[g] + shift,
      tone: toneAt(p),
    });
    const tris = triangulate(inner);
    for (const [i, j, k] of tris) {
      out.push([faceCorner(inner[i], 1), faceCorner(inner[j], 1), faceCorner(inner[k], 1)]);
      out.push([faceCorner(inner[k], -1), faceCorner(inner[j], -1), faceCorner(inner[i], -1)]);
    }
    // Rings from front to back: the inset face, the bevel's foot, the same behind.
    const rimHalf = (i: number) =>
      isSharp(ps[i]) ? 0 : Math.max(0.0004, thickness(rim[i][0]) / 2 - bevel * 0.8);
    let s = 0;
    const along = rim.map((p, i) => {
      if (i > 0) s += Math.hypot(p[0] - rim[i - 1][0], p[1] - rim[i - 1][1]);
      return s;
    });
    const round =
      s + Math.hypot(rim[0][0] - rim[rim.length - 1][0], rim[0][1] - rim[rim.length - 1][1]);
    const ring = (side: 1 | -1, onRim: boolean): RawCorner[] =>
      rim.map((_, i) => {
        const p = onRim ? rim[i] : inner[i];
        const half = onRim ? rimHalf(i) : thickness(p[0]) / 2;
        return {
          p: placed(
            piece.plane,
            p,
            lift(rim[i]) + (onRim ? 0 : lift(p) - lift(rim[i])) + side * half,
          ),
          along: outAndBack(along[i], round),
          tone: onRim ? 1 : isSharp(ps[i]) ? 0.7 : 0.84,
        };
      });
    const wall = (side: 1 | -1) =>
      ring(side, true).map((c, i) => ({ ...c, tone: isSharp(ps[i]) ? 1 : 0.4 + 0.2 * side }));
    if (bevel > 0 || sharp) band(out, ring(1, true), ring(1, false));
    band(out, wall(-1), wall(1));
    if (bevel > 0 || sharp) band(out, ring(-1, false), ring(-1, true));
  });
  return piece.plane === 'edge' ? out.map(([a, b, c]): RawTri => [a, c, b]) : out;
}

function rings(
  piece: Extract<Piece, { type: 'rings' }>,
  level: number,
  shape: Shape | undefined,
  shapes: Record<string, Shape>,
): RawTri[] {
  const { outline, dome } = resolveShape(piece, shape, shapes);
  const ps = splitEdges(
    outlinePoints(outline, level),
    level === 0 ? piece.cut : piece.cut && piece.cut * 1.9,
  ).map((q) => q.p);
  const lift = domeOf(ps, dome);
  const middle = [0, 1].map((k) => {
    const v = ps.map((p) => p[k]);
    return (Math.min(...v) + Math.max(...v)) / 2;
  });
  const size = Math.max(...ps.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1])));
  const kept =
    level === 0
      ? piece.rings
      : piece.loop
        ? piece.rings.filter((_, i, all) => i % 2 === 0 || all.length < 5 || i === all.length - 1)
        : coarsen(piece.rings, 0.1 * size, piece.by === 'inset' ? 1 : size);
  const shapeOf = (r: readonly [number, number]): Vec2 =>
    piece.by === 'inset' ? [size - r[0], r[1]] : [r[0] * size, r[1]];
  const tones = piece.loop
    ? loopTones(piece.rings.map(shapeOf))
    : convexity(piece.rings.map(shapeOf));
  let s = 0;
  const along = ps.map((p, i) => {
    if (i > 0) s += Math.hypot(p[0] - ps[i - 1][0], p[1] - ps[i - 1][1]);
    return s;
  });
  const round = s + Math.hypot(ps[0][0] - ps[ps.length - 1][0], ps[0][1] - ps[ps.length - 1][1]);
  const list = kept.map((r) => {
    const at =
      piece.by === 'inset'
        ? inset(ps, () => r[0])
        : ps.map((p): Vec2 => [lerp(middle[0], p[0], r[0]), lerp(middle[1], p[1], r[0])]);
    return at.map((p, i): RawCorner => ({
      p: placed(piece.plane, p, r[1] + lift(p)),
      along: outAndBack(along[i], round),
      tone: tones[piece.rings.indexOf(r)],
    }));
  });
  const out: RawTri[] = [];
  for (let i = 0; i + 1 < list.length; i++) band(out, list[i], list[i + 1]);
  if (piece.loop) band(out, list[list.length - 1], list[0]);
  else {
    cap(out, list[0], true);
    cap(out, list[list.length - 1], false);
  }
  return out;
}

function loopTones(points: readonly Vec2[]): number[] {
  const n = points.length;
  const turn = Math.sign(area(points)) || 1;
  return points.map((p, i) => {
    const u = unit(sub2(p, points[(i + n - 1) % n]));
    const v = unit(sub2(points[(i + 1) % n], p));
    return clamp(0.5 + 0.55 * turn * (u[0] * v[1] - u[1] * v[0]), 0.06, 0.95);
  });
}
const sub2 = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];

function pieceTris(
  piece: Piece,
  level: number,
  shape: Shape | undefined,
  shapes: Record<string, Shape>,
): RawTri[] {
  switch (piece.type) {
    case 'loft':
      return loft(piece, level);
    case 'lathe':
      return lathe(piece, level);
    case 'plate':
      return plate(piece, level, shape, shapes);
    case 'rings':
      return rings(piece, level, shape, shapes);
    case 'box': {
      const [x, y, z] = piece.size;
      const b = piece.bevel ?? 0;
      return plate(
        {
          ...piece,
          type: 'plate',
          plane: 'face',
          outline: { rect: [x, y], corner: b },
          thick: z,
          bevel: b,
        },
        level,
        undefined,
        shapes,
      );
    }
    case 'ball': {
      const points = Array.from({ length: piece.rows + 1 }, (_, i): Vec2 => {
        const a = Math.PI * (i / piece.rows);
        return [
          i === 0 || i === piece.rows ? 0 : piece.radius * Math.sin(a),
          -piece.radius * Math.cos(a),
        ];
      });
      const n = level === 0 ? piece.sides : Math.max(4, Math.round(piece.sides / 2));
      const round = 2 * Math.PI * piece.radius;
      const kept = level === 0 ? points : points.filter((_, i) => i % 2 === 0 || i === piece.rows);
      const list = kept.map((q) =>
        Array.from({ length: n }, (_, i): RawCorner => {
          const a = ((i + 0.5) / n) * 2 * Math.PI;
          return {
            p: [q[0] * Math.sin(a), q[1], q[0] * Math.cos(a)],
            along: outAndBack((i / n) * round, round),
            // Lit from above, dark below, as a painted ball is.
            tone: 0.5 + (0.42 * q[1]) / piece.radius,
          };
        }),
      );
      const out: RawTri[] = [];
      for (let i = 0; i + 1 < list.length; i++) band(out, list[i], list[i + 1]);
      return out;
    }
  }
}

function turned(p: Vec3, turn: Vec3 | undefined): Vec3 {
  if (!turn) return p;
  let [x, y, z] = p;
  const [a, b, c] = turn.map((t) => t * RAD);
  [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
  [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)];
  return [x, y, z];
}

function volume(tris: readonly RawTri[]): number {
  let v = 0;
  for (const [a, b, c] of tris) v += dot3(a.p, cross3(b.p, c.p));
  return v / 6;
}

/** A part's own pieces, or the ones it takes from another. */
function sourceOf(
  part: PartSpec,
  library: SpecLibrary,
): { pieces: Piece[]; scale: Vec3; from: PartSpec } {
  if (!part.like) return { pieces: part.pieces!, scale: [1, 1, 1], from: part };
  const from = library.parts.find((p) => p.id === part.like)!;
  return {
    pieces: [...from.pieces!, ...(part.pieces ?? [])],
    scale: part.scale ?? [1, 1, 1],
    from,
  };
}

/** Where a part's other parts are attached. */
export function jointsOf(part: PartSpec, library: SpecLibrary): Record<string, Vec3> {
  if (part.joints) return part.joints;
  const { scale, from } = sourceOf(part, library);
  return Object.fromEntries(
    Object.entries(from.joints ?? {}).map(([k, v]) => [k, v.map((x, i) => x * scale[i]) as Vec3]),
  );
}

/** The dye channels a part uses, in the channels' order. */
export function channelsOf(part: PartSpec, library: SpecLibrary): Set<string> {
  return new Set(sourceOf(part, library).pieces.map((p) => p.dye));
}

/** A part's mesh at a level. A rim is built on one of its shapes. */
export function buildPart(
  part: PartSpec,
  library: SpecLibrary,
  level: 0 | 1,
  shapeId = part.shape,
): RigidGeometry {
  const { pieces, scale, from } = sourceOf(part, library);
  const shape = library.shapes[shapeId ?? from.shape ?? ''];
  const rough = part.rough ?? from.rough ?? 0.0006;
  const soup: Soup = [];
  pieces.forEach((piece, index) => {
    if (level > 0 && piece.detail) return;
    let tris = pieceTris(piece, level, shape, library.shapes);
    if (volume(tris) < 0) tris = tris.map(([a, b, c]): RawTri => [a, c, b]);
    const strip = stripOf(piece.look, piece.dye);
    // What is longer than a strip is squeezed onto it whole; a ring round an outline then closes.
    const alongs = tris.flatMap((t) => t.map((c) => c.along));
    const from = Math.min(...alongs);
    const span = Math.max(...alongs) - from;
    const squeeze = Math.min(1, strip.length / span);
    const free = strip.length - span * squeeze;
    const [lo, hi] = piece.tone ?? [0, 1];
    const copies = piece.repeat?.count ?? 1;
    for (let k = 0; k < copies; k++)
      for (const flip of piece.mirror ? [false, true] : [false]) {
        const place = (p: Vec3): Vec3 => {
          let q: Vec3 = [
            p[0] * (piece.stretch?.[0] ?? 1),
            p[1] * (piece.stretch?.[1] ?? 1),
            p[2] * (piece.stretch?.[2] ?? 1),
          ];
          q = turned(q, piece.turn);
          q = [0, 1, 2].map((i) => q[i] + (piece.at?.[i] ?? 0)) as Vec3;
          if (flip) q[{ x: 0, y: 1, z: 2 }[piece.mirror!]] *= -1;
          if (piece.repeat) {
            q = turned(q, [0, (piece.repeat.turn ?? 0) * k, 0]);
            q = [0, 1, 2].map((i) => q[i] + (piece.repeat!.step?.[i] ?? 0) * k) as Vec3;
          }
          q = [0, 1, 2].map((i) => q[i] * scale[i]) as Vec3;
          // The same corner is moved the same way in every triangle, so no crack opens.
          const at = q.map((v) => Math.round(v * 2e4));
          return [0, 1, 2].map(
            (i) => q[i] + 2 * rough * (hash(at[0], at[1], at[2], i) - 0.5),
          ) as Vec3;
        };
        // Each copy starts elsewhere on the strip.
        const start = free * hash(index, k, flip ? 1 : 0);
        const corner = (c: RawCorner): Corner => ({
          p: place(c.p),
          uv: stripUv(strip, (c.along - from) * squeeze + start, lerp(lo, hi, c.tone)),
        });
        for (const [a, b, c] of tris)
          soup.push({
            corners: flip ? [corner(a), corner(c), corner(b)] : [corner(a), corner(b), corner(c)],
            crease: piece.crease ?? 48,
            solid: 1000 * index + 2 * k + (flip ? 1 : 0),
          });
      }
  });
  return finishMesh(soup);
}
