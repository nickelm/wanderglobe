/**
 * The roofs of a composed house as a body, an arrow or a camera meets them (P-065, D-1428): slabs
 * whose tops follow the covering as it is drawn, bent with the house. A slope is cut across and
 * along until every slab keeps within `ROOF.off` of it; a hip's slanting edge becomes steps.
 * What a slab says is where its top is, which way that falls and how steeply; whether a body
 * stands there or slides is the body's own rule, the same as on the ground.
 */
import { cos, sin } from '../../../core/exact';
import type { HouseBuild, RoofPlane, V3 } from './composeTypes';
import { rotate, warpPoint, warpRigid } from './warp';

/** A slab of roof in the build frame: a rectangle in plan with a sloping top. */
export interface RoofSlab {
  what: string;
  /** The middle of its top (m). */
  at: V3;
  /** Level unit direction its top falls in: x and z of the build frame. */
  down: [number, number];
  /** Half its plan along `down` and across it (m). */
  half: [number, number];
  /** Meters it falls per meter along `down`. */
  fall: number;
  /** How far it reaches down under its top (m, upright). */
  thick: number;
}

export const ROOF = {
  /** The most a slab's top may stand off the drawn covering's plane (m, upright). */
  off: 0.04,
  /** The most a slanting edge may step (m), and the narrowest slab cut for it. */
  step: 0.6,
  least: 0.35,
} as const;

/** A sloping top of a kit part, in the part's own frame: its height at both ends of one axis. */
interface Top {
  what: string;
  /** x0, x1, z0, z1 (m). */
  box: readonly [number, number, number, number];
  axis: 'x' | 'z';
  /** Its height at the low and the high end of that axis (m). */
  y: readonly [number, number];
  thick: number;
}
const top = (what: string, box: Top['box'], axis: Top['axis'], y: Top['y'], thick = 0.25): Top => ({
  what,
  box,
  axis,
  y,
  thick,
});
/** Two slopes that meet over the middle of x or z. */
const gable = (what: string, half: number, from: number, to: number, low: number, high: number) => [
  top(what, [-half, 0, from, to], 'x', [low, high]),
  top(what, [0, half, from, to], 'x', [high, low]),
];
const cap = (half: number, low: number, high: number): Top[] => [
  top('roof', [-1.2, 1.2, -half, 0], 'z', [low, high]),
  top('roof', [-1.2, 1.2, 0, half], 'z', [high, low]),
];

/** The small roofs and what stands on the large ones, as the kits' parts are drawn (m). */
const TOPS: Record<string, readonly Top[]> = {
  'lean-to-bay': [top('roof', [-1.2, 1.2, 0, 2.56], 'z', [2.23, 1.68])],
  'porch-small': gable('roof', 1.46, 0, 1.5, 1.99, 2.92),
  'porch-wide': gable('roof', 2.83, 0, 2.34, 2.62, 4.22),
  'dormer-gabled': gable('roof', 0.9, -1.85, 0.76, 0.84, 1.78),
  'dormer-eyebrow': [
    ...gable('roof', 0.55, -0.5, 0.62, 0.72, 1.02),
    top('roof', [-1.2, -0.55, -0.1, 0.62], 'x', [0, 0.72]),
    top('roof', [0.55, 1.2, -0.1, 0.62], 'x', [0.72, 0]),
  ],
  'chimney-rubble': [top('chimney', [-0.45, 0.6, -0.42, 0.42], 'x', [2.5, 2.44], 3)],
  'chimney-twin': [
    top('chimney', [-1.03, -0.15, -0.5, 0.5], 'x', [3.08, 3.08], 3.6),
    top('chimney', [0.15, 1.05, -0.5, 0.5], 'x', [2.37, 2.37], 2.9),
  ],
  'smoke-hood': [
    top('smoke hood', [-0.92, 0.92, -0.78, 0], 'z', [0.84, 1.14], 1.3),
    top('smoke hood', [-0.92, 0.92, 0, 0.78], 'z', [1.14, 0.84], 1.3),
  ],
  'thatch-ridge': cap(0.51, 0.12, 0.84),
  'turf-ridge': cap(0.47, 0.08, 0.42),
  'shingle-ridge': cap(0.32, 0, 0.36),
  'palm-ridge': cap(0.5, 0.06, 0.34),
};
/** The cone of thatch over a half-round end: its height at some radii, which eases at the drip (m). */
const CONE = {
  id: /-hip-cone$/,
  radius: 4.4,
  profile: [
    [0, 4.85],
    [1.8, 2.72],
    [3.5, 0.65],
    [4.4, -0.25],
  ],
  /** Slabs round it, and round an oval house's. */
  sectors: 7,
  oval: 11,
  /** A slab's width as a share of its place's at the outer edge: inside it laps its neighbors. */
  lap: 0.86,
} as const;

const onPlane = (p: RoofPlane, a: number, q: number, off: number): V3 => {
  const c = cos(p.pitch);
  const s = sin(p.pitch);
  return [
    p.o[0] + p.along[0] * a - p.out[0] * (q * c - off * s),
    p.o[1] + q * s + off * c,
    p.o[2] + p.along[2] * a - p.out[2] * (q * c - off * s),
  ];
};

/** How much of the line up a slope at `a` its cuts leave, or null. */
function kept(b: HouseBuild, p: RoofPlane, a: number): [number, number] | null {
  let lo = -p.drop;
  let hi = p.length;
  const at = onPlane(p, a, 0, p.top);
  const to = onPlane(p, a, 1, p.top);
  for (const k of p.clip) {
    const { n, d } = b.clips[k]!;
    const v = n[0] * at[0] + n[1] * at[1] + n[2] * at[2] - d;
    const g = n[0] * (to[0] - at[0]) + n[1] * (to[1] - at[1]) + n[2] * (to[2] - at[2]);
    if (Math.abs(g) < 1e-9) {
      if (v > 0) return null;
    } else if (g > 0) hi = Math.min(hi, -v / g);
    else lo = Math.max(lo, -v / g);
  }
  return hi - lo > 0.05 ? [lo, hi] : null;
}

/** Every slab of a house's roofs; empty where none is left. */
export function houseRoofs(b: HouseBuild): RoofSlab[] {
  const out: RoofSlab[] = [];
  for (const p of b.roofs) {
    const bent = (a: number, q: number): V3 => {
      const v = onPlane(p, a, q, p.top);
      return warpPoint(b.warp, v[0], v[1], v[2], [0, 0, 0]);
    };
    const cut = (a0: number, a1: number, q0: number, q1: number): void => {
      const am = (a0 + a1) / 2;
      const qm = (q0 + q1) / 2;
      const lo = bent(am, q0);
      const hi = bent(am, q1);
      const dx = lo[0] - hi[0];
      const dz = lo[2] - hi[2];
      const l = Math.sqrt(dx * dx + dz * dz) || 1;
      const down: [number, number] = [dx / l, dz / l];
      const fall = (hi[1] - lo[1]) / l;
      const c = bent(am, qm);
      const chord = (lo[1] + hi[1]) / 2;
      // The top halfway between its middle and the chord of its ends.
      const y = (c[1] + chord) / 2;
      const off = (a: number, q: number): number => {
        const v = bent(a, q);
        return Math.abs(v[1] - y + ((v[0] - c[0]) * down[0] + (v[2] - c[2]) * down[1]) * fall);
      };
      const side = Math.max(off(a0, qm), off(a1, qm), off(a0, q1), off(a1, q1));
      const up = Math.max(off(am, qm), off(am, q0), off(am, q1));
      if (Math.max(side, up) > ROOF.off) {
        if (up > ROOF.off && q1 - q0 > 0.5) {
          cut(a0, a1, q0, qm);
          cut(a0, a1, qm, q1);
          return;
        }
        if (a1 - a0 > 2 * ROOF.least) {
          cut(a0, am, q0, q1);
          cut(am, a1, q0, q1);
          return;
        }
      }
      out.push({
        what: 'roof',
        at: [(lo[0] + hi[0]) / 2, y, (lo[2] + hi[2]) / 2],
        down,
        half: [l / 2, (a1 - a0) / 2],
        fall,
        thick: p.top / cos(p.pitch) + 0.1,
      });
    };
    const strip = (a0: number, a1: number): void => {
      const am = (a0 + a1) / 2;
      const e = 1e-4;
      const [k0, k, k1] = [kept(b, p, a0 + e), kept(b, p, am), kept(b, p, a1 - e)];
      // What the cuts leave is convex, so the middle and the ends tell how much it varies.
      const uneven =
        !k0 || !k || !k1
          ? !!(k0 || k || k1)
          : [0, 1].some((i) => {
              const [x, y, z] = [k0[i]!, k[i]!, k1[i]!];
              return Math.max(x, y, z) - Math.min(x, y, z) > ROOF.step;
            });
      if (uneven && a1 - a0 > 2 * ROOF.least) {
        strip(a0, am);
        strip(am, a1);
      } else if (k) cut(a0, a1, k[0], k[1]);
    };
    const n = Math.max(1, Math.ceil((p.to - p.from) / 8));
    for (let i = 0; i < n; i++)
      strip(p.from + ((p.to - p.from) * i) / n, p.from + ((p.to - p.from) * (i + 1)) / n);
  }
  // Of a house the kit holds whole, the kit says where its roofs lie.
  out.push(...(b.slabs ?? []));
  for (const part of b.parts) {
    if (!(part.lods & 1)) continue;
    const rigid = part.cls === 'shell' ? null : warpRigid(b.warp, part.at, part.turn, part.about);
    const place = (x: number, y: number, z: number): V3 => {
      const v = rotate(rigid?.turn ?? part.turn, [
        x * part.scale[0],
        y * part.scale[1],
        z * part.scale[2],
      ]);
      const [ox, oy, oz] = rigid?.at ?? part.at;
      return rigid
        ? [ox + v[0], oy + v[1], oz + v[2]]
        : warpPoint(b.warp, ox + v[0], oy + v[1], oz + v[2], [0, 0, 0]);
    };
    for (const t of TOPS[part.part] ?? []) {
      const [x0, x1, z0, z1] = t.box;
      const [xm, zm] = [(x0 + x1) / 2, (z0 + z1) / 2];
      const x = t.axis === 'x';
      const p0 = x ? place(x0, t.y[0], zm) : place(xm, t.y[0], z0);
      const p1 = x ? place(x1, t.y[1], zm) : place(xm, t.y[1], z1);
      const wide = x ? (z1 - z0) * part.scale[2] : (x1 - x0) * Math.abs(part.scale[0]);
      out.push(slab(t.what, p0, p1, wide, t.thick * part.scale[1]));
    }
    if (CONE.id.test(part.part)) {
      // Each slab falls the way the straw does: straight out on a round cone, on an oval house's
      // turned toward its long side.
      const [sx, sz] = [Math.abs(part.scale[0]), Math.abs(part.scale[2])];
      const [ra, rb] = [CONE.radius * sx, CONE.radius * sz];
      const n = sx === sz ? CONE.sectors : CONE.oval;
      for (let i = 0; i < n; i++) {
        const [u0, u1] = [(Math.PI * i) / n - Math.PI / 2, (Math.PI * (i + 1)) / n - Math.PI / 2];
        const um = (u0 + u1) / 2;
        const [gx, gz] = [sin(um) / ra, cos(um) / rb];
        const g = Math.sqrt(gx * gx + gz * gz);
        const [dx, dz] = [gx / g, gz / g];
        for (let k = 0; k + 1 < CONE.profile.length; k++) {
          const [[m0, y0], [m1, y1]] = [CONE.profile[k]!, CONE.profile[k + 1]!];
          const [r0, r1] = [m0 / CONE.radius, m1 / CONE.radius];
          const fall = (y0 - y1) / (r1 - r0);
          const c = (r0 + r1) / 2;
          const [cx, cz] = [ra * sin(um) * c, rb * cos(um) * c];
          // Across the fall, to the farther of its place's two outer corners.
          const across = (u: number) =>
            Math.abs((ra * sin(u) * r1 - cx) * dz - (rb * cos(u) * r1 - cz) * dx);
          const wide = 2 * CONE.lap * Math.max(across(u0), across(u1));
          const at = (d: number) =>
            place((cx + dx * d) / sx, (y0 + y1) / 2 - fall * g * d, (cz + dz * d) / sz);
          out.push(slab('roof', at((r0 - c) / g), at((r1 - c) / g), wide, 0.4));
        }
      }
    }
  }
  return out;
}

/** The slab between the middles of its two ends. */
function slab(what: string, p0: V3, p1: V3, wide: number, thick: number): RoofSlab {
  const [hi, lo] = p0[1] >= p1[1] ? [p0, p1] : [p1, p0];
  const dx = lo[0] - hi[0];
  const dz = lo[2] - hi[2];
  const l = Math.sqrt(dx * dx + dz * dz) || 1;
  return {
    what,
    at: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
    down: [dx / l, dz / l],
    half: [l / 2, wide / 2],
    fall: (hi[1] - lo[1]) / l,
    thick,
  };
}
