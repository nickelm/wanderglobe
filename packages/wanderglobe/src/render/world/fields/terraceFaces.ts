/**
 * The stone faces of the terraces' risers (WP-2.64c, D-772): where a flight is flagged `stone`
 * (WP-2.64b, its settlement's boundaries are walls), its risers are faced with coursed dry stone.
 *
 * The face is drawn on the riser the edit stack draws, not instead of it: the flight's steps are a
 * function of the low ground (edits/terrace.ts's `terraceHeight`), so the riser of step `k` is
 * where the low ground's step coordinate `u = (e − hi − z0) / step` runs from `k + 1 − riser` to
 * `k + 1`. A grid over the flight (`FACE.grid` m) reads `u` and the drawn ground; each grid triangle
 * is clipped to the band of every riser it crosses (`FACE.band`, the steep middle of the
 * smoothstep), with `u` interpolated linearly, so the face's edges are smooth lines along the
 * contour and never the grid's squares; the face stands `FACE.lift` m over the drawn ground with
 * the ground's own smooth normal. Nothing changes the ground: the terraces stay as WP-2.64b drew
 * them. Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import type { TerraceFlight } from '../../../world/edits/terrace';
import { frameAt, polySd, toDir } from '../../../world/farmland/terraces';
import { srgbToLinear } from '../../common/palette';

/** The faces' tuning values (m unless noted). */
export const FACE = {
  /** Grid spacing over a flight. */
  grid: 2.5,
  /** The share of the riser's run faced: its smoothstep from `band[0]` to `band[1]`. */
  band: [0.1, 0.9] as const,
  /** Over the drawn ground. */
  lift: 0.1,
  /** Kept inside the flight's edge (its fade eases the steps out beyond). */
  inset: 3,
  /** Stone's colors (sRGB): courses alternate between them. */
  colors: ['#9D9486', '#A89F8F', '#918878'] as const,
};

/** What the face reads at a direction: the ground before the edits, its high band, the drawn ground. */
export type FaceSampler = (
  d: Readonly<Vec3d>,
) => { base: number; hi: number; final: number } | null | undefined;

/** A flight's face as flat arrays about `origin` (planet-centered m). */
export interface FaceGeometry {
  origin: Vec3d;
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  /** The painted kit's coordinates (m, along the contour and up) and material per vertex. */
  paint: Float32Array;
  triangles: number;
}

interface V {
  x: number;
  y: number;
  h: number;
  u: number;
  nx: number;
  ny: number;
}

const hexLin = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ];
};

/** Clips a polygon of grid vertices to u ≥ c (`keepAbove`) or u ≤ c. */
function clipU(poly: V[], c: number, keepAbove: boolean): V[] {
  const out: V[] = [];
  const inside = (v: V) => (keepAbove ? v.u >= c : v.u <= c);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const ia = inside(a);
    if (ia) out.push(a);
    if (ia !== inside(b)) {
      const t = (c - a.u) / (b.u - a.u);
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        h: a.h + (b.h - a.h) * t,
        u: c,
        nx: a.nx + (b.nx - a.nx) * t,
        ny: a.ny + (b.ny - a.ny) * t,
      });
    }
  }
  return out;
}

/**
 * The face of a stone flight, built a grid row per step of the generator (the layer's build
 * budget). Returns 'pending' where the ground under the flight is not resident yet (the sampler
 * asks for it), null where the flight shows no riser.
 */
export function* terraceFace(
  f: TerraceFlight,
  radius: number,
  sample: FaceSampler,
  material: number,
): Generator<void, FaceGeometry | null | 'pending'> {
  const R = radius;
  const frame = frameAt(f.center);
  const ring = Array.from(f.ring);
  let xmin = Infinity;
  let xmax = -Infinity;
  let ymin = Infinity;
  let ymax = -Infinity;
  for (let q = 0; q < ring.length; q += 2) {
    xmin = Math.min(xmin, ring[q]!);
    xmax = Math.max(xmax, ring[q]!);
    ymin = Math.min(ymin, ring[q + 1]!);
    ymax = Math.max(ymax, ring[q + 1]!);
  }
  const g = FACE.grid;
  const nx = Math.ceil((xmax - xmin) / g) + 1;
  const ny = Math.ceil((ymax - ymin) / g) + 1;
  const U = new Float64Array(nx * ny).fill(NaN);
  const H = new Float64Array(nx * ny).fill(NaN);
  const d = new Vec3d();
  // First the ground's tiles: every one under the flight resident, else wait.
  let missing = false;
  for (let x = xmin; x <= xmax + 64; x += 64)
    for (let y = ymin; y <= ymax + 64; y += 64)
      if (sample(toDir(frame, Math.min(x, xmax), Math.min(y, ymax), R, d)) === undefined)
        missing = true;
  if (missing) return 'pending';
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = xmin + i * g;
      const y = ymin + j * g;
      if (polySd(ring, x, y) > -FACE.inset) continue;
      const s = sample(toDir(frame, x, y, R, d));
      if (s === undefined) return 'pending';
      if (s === null) continue;
      U[j * nx + i] = (s.base - s.hi - f.z0) / f.step;
      H[j * nx + i] = s.final;
    }
    yield;
  }
  // The smooth normal from the drawn ground's differences (local x north, y east).
  const slope = (i: number, j: number): [number, number] => {
    const at = (a: number, b: number) =>
      a >= 0 && a < nx && b >= 0 && b < ny ? H[b * nx + a]! : NaN;
    const h0 = at(i, j);
    let hx = (at(i + 1, j) - at(i - 1, j)) / (2 * g);
    if (!Number.isFinite(hx))
      hx = Number.isFinite(at(i + 1, j))
        ? (at(i + 1, j) - h0) / g
        : Number.isFinite(at(i - 1, j))
          ? (h0 - at(i - 1, j)) / g
          : 0;
    let hy = (at(i, j + 1) - at(i, j - 1)) / (2 * g);
    if (!Number.isFinite(hy))
      hy = Number.isFinite(at(i, j + 1))
        ? (at(i, j + 1) - h0) / g
        : Number.isFinite(at(i, j - 1))
          ? (h0 - at(i, j - 1)) / g
          : 0;
    return [hx, hy];
  };
  // The flight's fall in u, for the courses' horizontal coordinate.
  let gx = 0;
  let gy = 0;
  for (let j = 1; j + 1 < ny; j++)
    for (let i = 1; i + 1 < nx; i++) {
      const a = U[j * nx + i + 1]! - U[j * nx + i - 1]!;
      const b = U[(j + 1) * nx + i]! - U[(j - 1) * nx + i]!;
      if (Number.isFinite(a) && Number.isFinite(b)) {
        gx += a;
        gy += b;
      }
    }
  const gl = Math.hypot(gx, gy) || 1;
  const px = -gy / gl;
  const py = gx / gl;
  const vert = (i: number, j: number): V | null => {
    const k = j * nx + i;
    const u = U[k]!;
    if (!Number.isFinite(u)) return null;
    const [hx, hy] = slope(i, j);
    return { x: xmin + i * g, y: ymin + j * g, h: H[k]!, u, nx: hx, ny: hy };
  };
  const a0 = 1 - f.riser;
  const lo = a0 + FACE.band[0] * f.riser;
  const hi = a0 + FACE.band[1] * f.riser;
  const origin = f.center.clone().scale(R);
  const up = f.center;
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const pnt: number[] = [];
  const colors = FACE.colors.map(hexLin);
  const p = new Vec3d();
  const emit = (v: V, k: number) => {
    toDir(frame, v.x, v.y, R, p);
    const r = R + v.h + FACE.lift;
    pos.push(p.x * r - origin.x, p.y * r - origin.y, p.z * r - origin.z);
    // Up less the slope along north and east.
    const n = new Vec3d(up.x, up.y, up.z)
      .addScaled(frame.north, -v.nx)
      .addScaled(frame.east, -v.ny)
      .normalize();
    nrm.push(n.x, n.y, n.z);
    // Courses: the riser's own color, a little lighter toward its crest.
    const c = colors[((k % 3) + 3) % 3]!;
    const lift = 0.94 + 0.12 * Math.min(1, Math.max(0, (v.u - k - lo) / (hi - lo)));
    col.push(c[0] * lift, c[1] * lift, c[2] * lift);
    pnt.push(v.x * px + v.y * py, v.h, material);
  };
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const v00 = vert(i, j);
      const v10 = vert(i + 1, j);
      const v11 = vert(i + 1, j + 1);
      const v01 = vert(i, j + 1);
      for (const tri of [
        [v00, v10, v11],
        [v00, v11, v01],
      ]) {
        if (!tri[0] || !tri[1] || !tri[2]) continue;
        const t = tri as V[];
        const umin = Math.min(t[0]!.u, t[1]!.u, t[2]!.u);
        const umax = Math.max(t[0]!.u, t[1]!.u, t[2]!.u);
        for (let k = Math.floor(umin - hi); k <= Math.floor(umax - lo); k++) {
          if (umax < k + lo || umin > k + hi) continue;
          let poly = clipU(t, k + lo, true);
          if (poly.length >= 3) poly = clipU(poly, k + hi, false);
          for (let q = 1; q + 1 < poly.length; q++) {
            emit(poly[0]!, k);
            emit(poly[q]!, k);
            emit(poly[q + 1]!, k);
          }
        }
      }
    }
    yield;
  }
  const triangles = pos.length / 9;
  if (triangles === 0) return null;
  return {
    origin,
    position: Float32Array.from(pos),
    normal: Float32Array.from(nrm),
    color: Float32Array.from(col),
    paint: Float32Array.from(pnt),
    triangles,
  };
}
