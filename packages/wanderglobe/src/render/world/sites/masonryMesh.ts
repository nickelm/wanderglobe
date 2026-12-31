/**
 * The mesh of a site's masonry (P-083, WP-3.18), from the cells that still stand
 * (`world/sites/masonry.ts`). Faces are whole strips from one edge to the next, so that a wall
 * costs what its outline costs; the outline is broken stone by stone, with a rough core where a
 * wall is cut open, earth and rubble along its foot, and slabs of paving on the ground.
 */
import { Vec3d } from '../../../core/vec3d';
import { die, MASONRY, mix2, seedOf, slabsOf } from '../../../world/sites/masonry';
import type { Slab } from '../../../world/sites/masonry';
import type { SiteStone } from '../../../world/sites/site';
import { frameOf } from '../../../world/sites/stones';

/** What a corner is made of: the painted stone of a face, the broken core of a wall, or earth. */
export const MASON_KIND = { face: 0, core: 1, earth: 2, slab: 3 } as const;

export const MASONRY_LOOK = {
  /** How far a broken corner strays, as a share of its cell, along the wall and up it. */
  stray: [0.3, 0.36],
  /** The edge between a face and the core is worn back by up to so much of the thickness, and no more (m). */
  worn: [0.16, 0.13],
  /** How far a course sticks out, and its height (m). */
  course: [0.09, 0.16],
  /** The earth along a wall's foot: its height on the wall and its reach from it (m). */
  heap: [0.42, 1.15],
  /** A slab of paving: its side, the gap round it, how far it stands out of the ground (m). */
  slab: [1.05, 0.04, 0.07],
  /** A drift of earth on a floor: for so many square meters one, its reach and its height (m). */
  drift: [38, 1.9, 0.24],
} as const;

/** Corners in meters from a site's origin: three to a triangle. */
export class Corners {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  /** Per corner: a tone over the stone's color, its height over the ground (m), its kind. */
  readonly tone: number[] = [];
  readonly over: number[] = [];
  readonly kind: number[] = [];
  /** Per corner of an even face, where it lies on the wall (m): along it and up. NaN for the rest. */
  readonly uv: number[] = [];
  get count(): number {
    return this.tone.length;
  }
}

type P = readonly [number, number, number];

/** Sets triangles given in a stone's own meters down in the site's. */
class Setter {
  tone = 1;
  kind: number = MASON_KIND.face;
  private readonly o: Vec3d;
  constructor(
    private readonly out: Corners,
    private readonly f: ReturnType<typeof frameOf>,
    origin: Readonly<Vec3d>,
  ) {
    this.o = f.at.clone().sub(origin);
  }

  private corner(p: P, n: P, u = NaN): void {
    const { x, y, z } = this.f;
    const { o, out } = this;
    out.position.push(
      o.x + x.x * p[0] + y.x * p[1] + z.x * p[2],
      o.y + x.y * p[0] + y.y * p[1] + z.y * p[2],
      o.z + x.z * p[0] + y.z * p[1] + z.z * p[2],
    );
    const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1;
    out.normal.push(
      (x.x * n[0] + y.x * n[1] + z.x * n[2]) / l,
      (x.y * n[0] + y.y * n[1] + z.y * n[2]) / l,
      (x.z * n[0] + y.z * n[1] + z.z * n[2]) / l,
    );
    out.tone.push(this.tone);
    out.over.push(p[1]);
    out.kind.push(this.kind);
    out.uv.push(u, p[1]);
  }

  /** A triangle that looks the way of `facing`; its corners' normals lean toward `na`, `nb` and `nc`. */
  tri(a: P, b: P, c: P, facing: P, na?: P, nb?: P, nc?: P): void {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
    if (l < 1e-7) return;
    const turn = n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] < 0 ? -1 : 1;
    n = [(n[0] * turn) / l, (n[1] * turn) / l, (n[2] * turn) / l];
    const at = (m?: P): P => (m ? [n[0] + m[0], n[1] + m[1], n[2] + m[2]] : n);
    this.corner(a, at(na));
    if (turn > 0) {
      this.corner(b, at(nb));
      this.corner(c, at(nc));
    } else {
      this.corner(c, at(nc));
      this.corner(b, at(nb));
    }
  }

  /** A triangle of a face that is even, however its worn corners lie: neither its light nor its courses have creases. */
  flat(a: P, b: P, c: P, facing: P): void {
    const along = Math.abs(facing[2]) > 0.5 ? 0 : 2;
    for (const p of [a, b, c]) this.corner(p, facing, p[along]);
  }

  quad(a: P, b: P, c: P, d: P, facing: P): void {
    this.tri(a, b, c, facing);
    this.tri(a, c, d, facing);
  }
}

/** One slab of masonry: its two faces, its broken edge and its courses. */
function slabMesh(b: Slab, set: Setter): void {
  const L = MASONRY_LOOK;
  const [w, n] = [b.cols, b.rows.length - 1];
  const has = (i: number, j: number): boolean =>
    i >= 0 && i < w && j >= 0 && j < n && b.stands[j * w + i] === 1;
  // In the slab's own plan: u along it, y up, t through it.
  const place = (u: number, y: number, t: number): P =>
    b.turned ? [b.x + t, y, b.z + u] : [b.x + u, y, b.z + t];
  const wayOf = (u: number, y: number, t: number): P => (b.turned ? [t, y, u] : [u, y, t]);

  /** A corner of the grid that lies on the broken edge: on either face, and the core between them. */
  const known = new Map<number, { face: [P, P]; core: P; out: P } | null>();
  const edgeAt = (i: number, j: number): { face: [P, P]; core: P; out: P } | null => {
    const key = j * (w + 1) + i;
    let e = known.get(key);
    if (e !== undefined) return e;
    const [a, c, d, f] = [has(i - 1, j - 1), has(i, j - 1), has(i - 1, j), has(i, j)];
    const all = j === 0 ? d && f : a && c && d && f;
    if (all || !(a || c || d || f)) e = null;
    else {
      // Away from what stands.
      let ox = (c ? 0 : 1) + (f ? 0 : 1) - (a ? 0 : 1) - (d ? 0 : 1);
      let oy = (d ? 0 : 1) + (f ? 0 : 1) - (j > 0 ? (a ? 0 : 1) + (c ? 0 : 1) : 2);
      if (j === 0) oy = 0;
      const ol = Math.sqrt(ox * ox + oy * oy) || 1;
      ox /= ol;
      oy /= ol;
      const u = i * b.dx;
      const y = b.rows[j]!;
      const dy = j > 1 ? y - b.rows[j - 1]! : b.rows[2]! - b.rows[1]!;
      const line = b.dressed?.(u, y) ?? null;
      const s = mix2(b.seed, key);
      const stray = (k: number): [number, number] => {
        if (line) return line;
        const under = j <= 1 ? 0 : 1;
        return [
          u + (2 * die(s, k) - 1) * L.stray[0] * b.dx,
          y + (2 * die(s, k + 1) - 1) * L.stray[1] * dy * under,
        ];
      };
      const back = (k: number): number =>
        line ? 0 : Math.min(L.worn[0] * b.thick, L.worn[1]) * die(s, k);
      const [f0, f1] = [stray(1), stray(3)];
      const swell = line ? 0 : (0.75 * die(s, 5) - 0.3) * Math.min(b.dx, dy, b.thick);
      e = {
        face: [place(f0[0], f0[1], back(6)), place(f1[0], f1[1], b.thick - back(7))],
        core: place(
          (f0[0] + f1[0]) / 2 + ox * swell,
          (f0[1] + f1[1]) / 2 + oy * swell,
          b.thick * (line ? 0.5 : 0.35 + 0.3 * die(s, 8)),
        ),
        out: wayOf(ox, oy, 0),
      };
    }
    known.set(key, e);
    return e;
  };

  // The faces: from each foot or sill to the edge over it, a strip between the grid's lines.
  set.kind = MASON_KIND.face;
  for (const side of [0, 1] as const) {
    const facing = wayOf(0, 0, side === 0 ? -1 : 1);
    const chain = (i: number, from: number, to: number): P[] => {
      const got: P[] = [];
      for (let j = from; j <= to; j++) {
        const e = edgeAt(i, j);
        if (e) got.push(e.face[side]);
        else if (j === from || j === to) got.push(place(i * b.dx, b.rows[j]!, side * b.thick));
      }
      return got;
    };
    for (let i = 0; i < w; i++)
      for (let j = 0; j < n; j++) {
        if (!has(i, j)) continue;
        const from = j;
        while (has(i, j + 1)) j++;
        const [l, r] = [chain(i, from, j + 1), chain(i + 1, from, j + 1)];
        let [a, c] = [0, 0];
        while (a < l.length - 1 || c < r.length - 1) {
          const left = c === r.length - 1 || (a < l.length - 1 && l[a + 1]![1] <= r[c + 1]![1]);
          const [p, q] = [l[a]!, r[c]!];
          const e = left ? l[++a]! : r[++c]!;
          set.flat(p, q, e, facing);
        }
      }
  }

  // The broken edge: two strips over the core.
  const rim = (i0: number, j0: number, i1: number, j1: number, facing: P): void => {
    const [p, q] = [edgeAt(i0, j0)!, edgeAt(i1, j1)!];
    const dressed = b.dressed?.((i0 + i1) * 0.5 * b.dx, (b.rows[j0]! + b.rows[j1]!) / 2);
    set.kind = dressed ? MASON_KIND.face : MASON_KIND.core;
    set.tone = dressed ? 1.04 : 0.84 + 0.2 * die(b.seed, 7 + j0 * 97 + i0 * 13 + i1);
    for (const side of [0, 1] as const) {
      const [a, c] = [p.face[side], q.face[side]];
      set.tri(a, c, q.core, facing, half(p.out), half(q.out), half(q.out));
      set.tri(a, q.core, p.core, facing, half(p.out), half(q.out), half(p.out));
    }
  };
  for (let i = 0; i < w; i++)
    for (let j = 0; j < n; j++) {
      if (!has(i, j)) continue;
      if (!has(i, j + 1)) rim(i, j + 1, i + 1, j + 1, [0, 1, 0]);
      if (j > 0 && !has(i, j - 1)) rim(i, j, i + 1, j, [0, -1, 0]);
      if (!has(i - 1, j)) rim(i, j, i, j + 1, wayOf(-1, 0, 0));
      if (!has(i + 1, j)) rim(i + 1, j, i + 1, j + 1, wayOf(1, 0, 0));
    }

  // Courses that stick out, where the stones over and under them still stand.
  set.kind = MASON_KIND.face;
  set.tone = 0.93;
  const [out, high] = L.course;
  for (const j of b.courses)
    for (let i = 0; i < w; i++) {
      const whole = (k: number): boolean => has(k, j) && has(k, j - 1) && has(k, j + 1);
      if (!whole(i)) continue;
      const from = i;
      while (whole(i + 1)) i++;
      const [u0, u1] = [from * b.dx, (i + 1) * b.dx];
      const y = b.rows[j]!;
      for (const side of [0, 1]) {
        const [t0, t1] = side === 0 ? [0, -out] : [b.thick, b.thick + out];
        const s = side === 0 ? -1 : 1;
        const [a, c] = [place(u0, y, t1), place(u1, y, t1)];
        const [a1, c1] = [place(u0, y + high, t1), place(u1, y + high, t1)];
        set.quad(a, c, c1, a1, wayOf(0, 0, s));
        // Level: a top that sloped would be seen from below, sunlit over a wall in the shade.
        set.quad(a1, c1, place(u1, y + high, t0), place(u0, y + high, t0), [0, 1, 0]);
        set.quad(a, c, place(u1, y, t0), place(u0, y, t0), [0, -1, 0]);
        set.quad(a, a1, place(u0, y + high, t0), place(u0, y, t0), wayOf(-1, 0, 0));
        set.quad(c, c1, place(u1, y + high, t0), place(u1, y, t0), wayOf(1, 0, 0));
      }
    }
  set.tone = 1;
}
const half = (n: P): P => [0.7 * n[0], 0.7 * n[1], 0.7 * n[2]];

/** Earth and rubble along both sides of a slab's foot, on ground that falls by `fall` (m per m). */
function heap(b: Slab, set: Setter, fall: (x: number, z: number) => number): void {
  const [high, wide] = MASONRY_LOOK.heap;
  const n = Math.max(2, Math.round((b.cols * b.dx) / 1.5));
  const tall = b.rows[b.rows.length - 1]!;
  const base = Math.min(high, 0.35 * tall);
  const at = (u: number, t: number): [number, number] =>
    b.turned ? [b.x + t, b.z + u] : [b.x + u, b.z + t];
  set.kind = MASON_KIND.earth;
  for (const side of [0, 1]) {
    const sign = side === 0 ? -1 : 1;
    const s = mix2(b.seed, 70 + side);
    const foot = side === 0 ? 0 : b.thick;
    let last: { up: P; mid: P; low: P } | null = null;
    for (let k = 0; k <= n; k++) {
      const end = k === 0 || k === n;
      const u = (k / n) * b.cols * b.dx + (end ? 0 : 0.5 * (die(s, k) - 0.5));
      const much = (end ? 0.35 : 1) * (0.25 + 0.95 * die(s, 40 + k));
      const reach = wide * (0.5 + 0.7 * much);
      const point = (t: number, y: number): P => {
        const [x, z] = at(u, foot + sign * t);
        return [x, fall(x, z) + y, z];
      };
      const here = {
        up: point(-0.05, base * much),
        mid: point(0.42 * reach, base * much * (0.35 + 0.35 * die(s, 80 + k))),
        low: point(reach, -0.12),
      };
      if (last) {
        set.tone = 0.9 + 0.2 * die(s, 120 + k);
        set.quad(last.up, here.up, here.mid, last.mid, [0, 1, 0]);
        set.quad(last.mid, here.mid, here.low, last.low, [0, 1, 0]);
      }
      last = here;
    }
  }
  set.tone = 1;
}

/** Slabs of paving that follow the ground: `size` long and wide, `kept` of them left. */
function floor(s: SiteStone, set: Setter, fall: (x: number, z: number) => number): void {
  const [long, wide] = s.size;
  const [side, gap, up] = MASONRY_LOOK.slab;
  const [cols, rows] = [Math.max(1, Math.round(long / side)), Math.max(1, Math.round(wide / side))];
  const [dx, dz] = [long / cols, wide / rows];
  const seed = seedOf(s);
  const kept = s.kept ?? 1;
  set.kind = MASON_KIND.slab;
  // Whole patches have gone rather than single slabs.
  const patch = (i: number, j: number): number => {
    const [x, y] = [i / 3.1, j / 3.1];
    const [a, b] = [Math.floor(x), Math.floor(y)];
    const [f, g] = [x - a, y - b];
    const v = (p: number, q: number): number => die(seed, 1000 + 131 * p + q);
    return (
      (v(a, b) * (1 - f) + v(a + 1, b) * f) * (1 - g) +
      (v(a, b + 1) * (1 - f) + v(a + 1, b + 1) * f) * g
    );
  };
  const middle = (i: number, j: number): [number, number] => [
    -long / 2 + (i + 0.5) * dx,
    -wide / 2 + (j + 0.5) * dz,
  ];
  const lies = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= cols || j >= rows) return false;
    return 0.65 * patch(i, j) + 0.35 * die(mix2(seed, i * 257 + j), 0) < 0.2 + 0.7 * kept;
  };
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      if (!lies(i, j)) continue;
      const k = mix2(seed, i * 257 + j);
      const [cx, cz] = middle(i, j);
      // Its sides show only where a neighbor has gone.
      const inner = lies(i - 1, j) && lies(i + 1, j) && lies(i, j - 1) && lies(i, j + 1);
      const y = fall(cx, cz) + up * (0.55 + 0.6 * die(k, 1));
      const [tx, tz] = [0.05 * (die(k, 2) - 0.5), 0.05 * (die(k, 3) - 0.5)];
      const [hx, hz] = [dx / 2 - gap * (0.5 + die(k, 4)), dz / 2 - gap * (0.5 + die(k, 5))];
      // The ground under it falls, and it with the ground.
      const sx = (fall(cx + hx, cz) - fall(cx - hx, cz)) / (2 * hx) + tx;
      const sz = (fall(cx, cz + hz) - fall(cx, cz - hz)) / (2 * hz) + tz;
      const p = (x: number, z: number, down = 0): P => [cx + x, y + sx * x + sz * z - down, cz + z];
      // One corner of some has broken off.
      const cut = die(k, 6) < 0.3 ? 0.35 : 0.06;
      const ring: P[] = [];
      const low: P[] = [];
      for (const [x, z] of [
        ...[
          [-hx, -hz],
          [hx, -hz],
          [hx, hz - 2 * hz * cut],
        ],
        ...[
          [hx - 2 * hx * cut, hz],
          [-hx, hz],
        ],
      ] as [number, number][]) {
        ring.push(p(x, z));
        low.push(p(x * 1.02, z * 1.02, 0.2));
      }
      set.tone = 0.86 + 0.28 * die(k, 7);
      for (let q = 1; q + 1 < ring.length; q++)
        set.tri(ring[0]!, ring[q]!, ring[q + 1]!, [0, 1, 0]);
      for (let q = 0; q < ring.length && !inner; q++) {
        const r = (q + 1) % ring.length;
        const mid: P = [ring[q]![0] + ring[r]![0] - 2 * cx, 0, ring[q]![2] + ring[r]![2] - 2 * cz];
        set.quad(ring[q]!, ring[r]!, low[r]!, low[q]!, mid);
      }
    }
  // Wind and rain have carried earth in.
  const [per, reach, tall] = MASONRY_LOOK.drift;
  set.kind = MASON_KIND.earth;
  for (let d = 0; d < Math.round((long * wide) / per); d++) {
    const k = mix2(seed, 90_000 + d);
    const far = reach * (0.6 + 0.8 * die(k, 0));
    const high = tall * (0.5 + 0.8 * die(k, 1));
    const [mx, mz] = [(die(k, 2) - 0.5) * (long - far), (die(k, 3) - 0.5) * (wide - far)];
    const n = 8;
    const ring = (share: number, up2: number): P[] =>
      Array.from({ length: n }, (_, q) => {
        const [c, s2] = TURN[q]!;
        const a = share * far * (0.75 + 0.5 * die(k, 10 + q));
        const [x, z] = [mx + a * c, mz + 0.7 * a * s2];
        return [x, fall(x, z) + up2 * (0.7 + 0.6 * die(k, 30 + q)), z];
      });
    const top: P = [mx, fall(mx, mz) + high, mz];
    const [mid, low] = [ring(0.5, 0.62 * high), ring(1, -0.04)];
    set.tone = 0.92 + 0.16 * die(k, 4);
    for (let q = 0; q < n; q++) {
      const r = (q + 1) % n;
      set.tri(top, mid[q]!, mid[r]!, [0, 1, 0]);
      set.quad(mid[q]!, mid[r]!, low[r]!, low[q]!, [0, 1, 0]);
    }
  }
  set.tone = 1;
}
/** The eight ways round. */
const D = Math.SQRT1_2;
const TURN = [[1, 0], [D, D], [0, 1], [-D, D], [-1, 0], [-D, -D], [0, -1], [D, -D]] as const; // prettier-ignore

/** A pool's lining: a round kerb, some of it gone, the sides under it and a tiled bottom with silt on it. */
function basin(s: SiteStone, set: Setter, fall: (x: number, z: number) => number): void {
  const { kerb, sides, bed } = MASONRY;
  const [far, high] = [s.size[0] / 2, s.size[2]];
  const seed = seedOf(s);
  const inner = far - kerb;
  const at = (k: number, r: number, y: number): P => {
    const a = (k * 2 * Math.PI) / sides;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  };
  for (let k = 0; k < sides; k++) {
    const d = mix2(seed, k);
    const gone = die(d, 0) > (s.kept ?? 1);
    // A stone of the kerb that is gone leaves the lining under it, a hand lower.
    const top = high - (gone ? 0.2 + 0.1 * die(d, 1) : 0.05 * die(d, 1));
    const [over, tilt] = [gone ? 0 : 0.07, 0.04 * (die(d, 2) - 0.5)];
    const out = at(k + 0.5, 1, 0);
    const back: P = [-out[0], 0, -out[2]];
    set.kind = gone ? MASON_KIND.core : MASON_KIND.slab;
    set.tone = 0.92 + 0.22 * die(d, 3);
    const e = gone ? 0 : 0.02;
    const [a, b] = [at(k + e, inner - over, top), at(k + 1 - e, inner - over, top + tilt)];
    const [c, f] = [at(k + 1 - e, far + over, top + tilt), at(k + e, far + over, top)];
    const down = (p: P): P => [p[0], top - 0.18, p[2]];
    set.quad(a, b, c, f, [0, 1, 0]);
    set.quad(a, b, down(b), down(a), back);
    set.quad(f, c, down(c), down(f), out);
    set.kind = MASON_KIND.face;
    set.tone = 0.95;
    const under = top - 0.16;
    set.quad(
      at(k, inner, under),
      at(k + 1, inner, under),
      at(k + 1, inner, 0),
      at(k, inner, 0),
      back,
    );
    set.quad(at(k, far, under), at(k + 1, far, under), at(k + 1, far, -0.5), at(k, far, -0.5), out);
    // The bottom in two rings of tiles.
    set.kind = MASON_KIND.slab;
    for (const [r0, r1] of [
      [0.02, 0.5],
      [0.5, 1],
    ] as const) {
      set.tone = 1.05 + 0.2 * die(d, 10 + 2 * r0);
      const [p, q] = [r0 * inner, r1 * inner];
      set.quad(at(k, p, bed), at(k + 1, p, bed), at(k + 1, q, bed), at(k, q, bed), [0, 1, 0]);
    }
  }
  // Earth fills the pit round the lining, up to the yard.
  set.kind = MASON_KIND.earth;
  const yard = (k: number): P[] => {
    const a = at(k, far + 1.9, 0);
    const y = fall(a[0], a[2]);
    const up = Math.min(high - 0.15, y + 0.12 + 0.1 * die(seed, 70 + (k % sides)));
    return [at(k, far - 0.05, up), at(k, far + 1, (up + y) / 2 + 0.05), [a[0], y - 0.05, a[2]]];
  };
  for (let k = 0; k < sides; k++) {
    const [p, q] = [yard(k), yard(k + 1)];
    set.tone = 0.9 + 0.2 * die(seed, 90 + k);
    for (const r of [0, 1]) set.quad(p[r]!, q[r]!, q[r + 1]!, p[r + 1]!, [0, 1, 0]);
  }
  // Silt has washed to one side of it.
  const from = Math.floor(sides * die(seed, 50));
  const rim = (k: number, r: number, y: number): P => at(from + k, r, y);
  for (let k = 0; k < sides / 2; k++) {
    const much = (q: number): number => 0.3 * Math.sin((q * 2 * Math.PI) / sides);
    const near = (q: number): number =>
      inner * (1 - 2.6 * much(q) * (0.8 + 0.4 * die(seed, 60 + q)));
    set.tone = 0.8;
    const [a, b] = [rim(k, inner, bed + 0.9 * much(k)), rim(k + 1, inner, bed + 0.9 * much(k + 1))]; // prettier-ignore
    set.quad(a, b, rim(k + 1, near(k + 1), bed + 0.01), rim(k, near(k), bed + 0.01), [0, 1, 0]);
  }
  set.tone = 1;
}

/**
 * A wall, a gable, a tower or a floor on ground `at` m high under its middle, into `out`; `fall`
 * tells how much higher the ground is `x` m along it and `z` m across.
 */
export function buildMasonry(
  out: Corners,
  s: SiteStone,
  at: number,
  R: number,
  origin: Readonly<Vec3d>,
  fall: (x: number, z: number) => number,
): void {
  const frame = frameOf(s, at, R);
  if (s.shape === 'floor') return floor(s, new Setter(out, frame, origin), fall);
  if (s.shape === 'basin') return basin(s, new Setter(out, frame, origin), fall);
  // A slab's own plan begins at the wall's near side.
  const middle = s.size[1] / 2;
  frame.at.addScaled(frame.z, -middle);
  const set = new Setter(out, frame, origin);
  for (const b of slabsOf(s)) {
    slabMesh(b, set);
    heap(b, set, (x, z) => fall(x, z - middle));
  }
}
