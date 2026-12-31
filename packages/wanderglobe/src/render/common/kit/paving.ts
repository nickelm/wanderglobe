/**
 * What a grown settlement lays on its ground (P-065): cobbled and flagged strips along streets,
 * paved squares, flights of steps and dry-stone retaining walls, as `KitMesh`es written in code.
 *
 * Everything is built in a cell's own flat frame, the basis `planBasis` gives at the cell's
 * middle with angle 0: x east, y up over the cell's datum, z south (`PlanSpot`). The sphere's
 * drop within the cell is taken off here. Paving follows the finished ground, asked at each of
 * its vertices; its edges dip under it, so a strip never ends in a floating rim.
 */
import type { SettlementFrame } from '../../../world/settlements/frame';
import { clipHalfPlane, pointInPoly, segDist } from '../../../world/settlements/geom';
import type { RetainingRun, StairFlight } from '../../../world/settlements/grown/types';
import type { V3 } from '../../../world/settlements/grown/warp';
import { hash01, UV_TILE } from './cellMesh';
import { SLOT_INDEX } from './kitGlb';
import type { KitMesh } from './kitGlb';

/** The finished ground's height (m over the sphere) at a plan's (x, y), or null where unknown. */
export type GroundHeight = (x: number, y: number) => number | null;

/** A square cell of a plan: its middle, half its side and the datum its heights count from. */
export interface PlanSpot {
  x: number;
  y: number;
  half: number;
  z: number;
  frame: SettlementFrame;
}

const inside = (c: PlanSpot, x: number, y: number) =>
  x >= c.x - c.half && x < c.x + c.half && y >= c.y - c.half && y < c.y + c.half;

/** Tuning (m): how paving lies on the ground. */
export const PAVING = {
  /** Over the ground, and the crown of a street over its edges. */
  lift: 0.035,
  camber: 0.05,
  /** Length between stations, and a square's tiles. */
  step: 2,
  tile: 2.5,
  /** The rim's width and how far it dips under the ground. */
  rim: 0.22,
  dip: 0.08,
  /** How far in from its border paving may lack stones, and over how much of a street's end. */
  fray: 2,
  end: 5,
} as const;

/** Collects quads and triangles in a cell's frame. */
export class PlanMesh {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private t: number[] = [];
  private s: number[] = [];
  private i: number[] = [];
  /** Per vertex, how far in from the paving's border it lies: 0 on it, 1 from `PAVING.fray` on. */
  private e: number[] = [];

  constructor(readonly spot: PlanSpot) {}

  get empty(): boolean {
    return this.i.length === 0;
  }

  /** A plan's point in the cell's frame. */
  at(x: number, y: number, z: number): V3 {
    const { spot } = this;
    const dx = x - spot.x;
    const dy = y - spot.y;
    return [dx, z - spot.z - (dx * dx + dy * dy) / (2 * spot.frame.radius), -dy];
  }

  vertex(
    p: V3,
    normal: Readonly<V3>,
    u: number,
    v: number,
    slot: number,
    shade = 1,
    whole = 1,
  ): number {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(normal[0], normal[1], normal[2]);
    this.c.push(shade, shade, shade);
    this.t.push(u, v);
    this.s.push(slot);
    this.e.push(Math.round(255 * Math.max(0, Math.min(1, whole))));
    return this.s.length - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.i.push(a, b, c);
  }

  /** A flat quad, counterclockwise from outside; `uv` per corner and `shade` at its foot and top. */
  quad(
    a: V3,
    b: V3,
    c: V3,
    d: V3,
    uv: readonly [number, number, number, number],
    slot: number,
    shade: readonly [number, number] = [1, 1],
  ): void {
    const n = faceNormal(a, b, c);
    const [u0, v0, u1, v1] = uv;
    const i = this.vertex(a, n, u0, v0, slot, shade[0]);
    this.vertex(b, n, u1, v0, slot, shade[0]);
    this.vertex(c, n, u1, v1, slot, shade[1]);
    this.vertex(d, n, u0, v1, slot, shade[1]);
    this.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  finish(): KitMesh & { whole: Uint8Array } {
    return {
      position: Float32Array.from(this.p),
      normal: Float32Array.from(this.n),
      color: Float32Array.from(this.c),
      uv: Float32Array.from(this.t),
      slot: Uint8Array.from(this.s),
      index: Uint32Array.from(this.i),
      whole: Uint8Array.from(this.e),
    };
  }
}

function faceNormal(a: V3, b: V3, c: V3): V3 {
  const x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const y = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: V3 = [
    x[1]! * y[2]! - x[2]! * y[1]!,
    x[2]! * y[0]! - x[0]! * y[2]!,
    x[0]! * y[1]! - x[1]! * y[0]!,
  ];
  const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

/** The ground's unit normal at (x, y) in a cell's frame, from a height function. */
function groundNormal(height: (x: number, y: number) => number, x: number, y: number): V3 {
  const e = 0.75;
  const gx = (height(x + e, y) - height(x - e, y)) / (2 * e);
  const gy = (height(x, y + e) - height(x, y - e)) / (2 * e);
  const l = Math.sqrt(gx * gx + gy * gy + 1);
  return [-gx / l, 1 / l, gy / l];
}

export interface Strip {
  /** x, y per point, in the plan. */
  points: ArrayLike<number>;
  /** Design height per point (m), used where the ground is not known. */
  z?: ArrayLike<number>;
  halfWidth: number;
  /** Its number, which lifts it a little differently from the strips it crosses. */
  key: number;
  /** Whether its first and its last point are ends of the paving, where it runs out into earth. */
  ends?: readonly [boolean, boolean];
  /** Whether other paving covers a point, so that no border runs there. */
  paved?: (x: number, y: number) => boolean;
}

/** Lays a street's paving within a cell: cambered, following the ground across and along. */
export function layStrip(out: PlanMesh, strip: Strip, ground: GroundHeight, slot: number): void {
  const { points: P, halfWidth: w } = strip;
  const count = P.length / 2;
  const lift = PAVING.lift + (((strip.key % 5) + 5) % 5) * 0.006;
  // Across: the buried rim, the edge, half way, the crown, and the same back.
  const across = [-w - PAVING.rim, -w, -w * 0.5, 0, w * 0.5, w, w + PAVING.rim];
  let total = 0;
  for (let i = 0; i + 3 < P.length; i += 2)
    total += Math.sqrt((P[i + 2]! - P[i]!) ** 2 + (P[i + 3]! - P[i + 1]!) ** 2);
  let gone = 0;
  let from = 0;
  for (let s = 0; s + 1 < count; s++) {
    const ax = P[s * 2]!;
    const ay = P[s * 2 + 1]!;
    const bx = P[s * 2 + 2]!;
    const by = P[s * 2 + 3]!;
    const length = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
    if (length < 1e-6) continue;
    const near =
      Math.max(Math.abs((ax + bx) / 2 - out.spot.x), Math.abs((ay + by) / 2 - out.spot.y)) <
      out.spot.half + length;
    const steps = near ? Math.max(1, Math.ceil(length / PAVING.step)) : 0;
    const side0 = bisector(P, s, count);
    const side1 = bisector(P, s + 1, count);
    let before: number[] | null = null;
    for (let k = 0; k <= steps && steps > 0; k++) {
      const t = k / steps;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      const mid = (k + 0.5) / steps;
      const here = inside(out.spot, ax + (bx - ax) * mid, ay + (by - ay) * mid) && k < steps;
      const last = (k - 0.5) / steps;
      const was = k > 0 && inside(out.spot, ax + (bx - ax) * last, ay + (by - ay) * last);
      if (!here && !was) {
        before = null;
        continue;
      }
      const lx = side0[0] + (side1[0] - side0[0]) * t;
      const ly = side0[1] + (side1[1] - side0[1]) * t;
      const design = strip.z ? strip.z[s]! + (strip.z[s + 1]! - strip.z[s]!) * t : 0;
      const height = (px: number, py: number) => ground(px, py) ?? design;
      const run = gone + length * t;
      const toEnd = Math.min(
        strip.ends?.[0] ? run : Infinity,
        strip.ends?.[1] ? total - run : Infinity,
      );
      /** How far in from the border a point `d` from the middle lies, as a share of `fray`. */
      const whole = (d: number): number => {
        const side = d < 0 ? -1 : 1;
        const out = side * (w + 0.7);
        const open = d !== 0 && !strip.paved?.(x + lx * out, y + ly * out);
        return Math.min(open ? (w - Math.abs(d)) / PAVING.fray : 1, toEnd / PAVING.end);
      };
      // A row's coordinates, `v` along from the tile it is counted in.
      const lay = (v: number): number[] =>
        across.map((d) => {
          const px = x + lx * d;
          const py = y + ly * d;
          const rim = Math.abs(d) > w + 1e-6;
          const crown = PAVING.camber * (1 - Math.min(1, (d / w) * (d / w)));
          const z = height(px, py) + (rim ? -PAVING.dip : lift + crown);
          const normal = groundNormal(height, px, py);
          return out.vertex(
            out.at(px, py, z),
            normal,
            d,
            v,
            slot,
            rim ? 0.72 : Math.abs(d) > w * 0.75 ? 0.86 : 1,
            strip.ends ? whole(d) : 1,
          );
        });
      const v = from + length * t;
      const tile = tileOf(from + length * last);
      const row = lay(v - (before && was ? tile : tileOf(v)));
      if (before && was)
        for (let c = 0; c + 1 < row.length; c++) {
          out.triangle(before[c]!, row[c + 1]!, before[c + 1]!);
          out.triangle(before[c]!, row[c]!, row[c + 1]!);
        }
      // The next stretch counts from a tile of its own: a second row at the joint.
      before = !here ? null : before && was && tileOf(v) !== tile ? lay(v - tileOf(v)) : row;
    }
    from = (from + length) % UV_TILE;
    gone += length;
  }
}

/** The normal to the right at a polyline's point, long enough to keep the width at a bend (at most 1.6). */
function bisector(P: ArrayLike<number>, i: number, count: number): [number, number] {
  const side = (a: number): [number, number] | null => {
    if (a < 0 || a + 1 >= count) return null;
    const dx = P[a * 2 + 2]! - P[a * 2]!;
    const dy = P[a * 2 + 3]! - P[a * 2 + 1]!;
    const l = Math.sqrt(dx * dx + dy * dy);
    return l < 1e-6 ? null : [dy / l, -dx / l];
  };
  const a = side(i - 1);
  const b = side(i);
  if (!a || !b) return a ?? b ?? [0, 1];
  const mx = a[0] + b[0];
  const my = a[1] + b[1];
  const l = Math.sqrt(mx * mx + my * my);
  if (l < 0.2) return b;
  const k = Math.min(1.6, 2 / l) / l;
  return [mx * k, my * k];
}

/** Paves the part of an area (counterclockwise) that lies in a cell, tile by tile. */
export function layArea(
  out: PlanMesh,
  outline: number[],
  z: number,
  ground: GroundHeight,
  slot: number,
  paved?: (x: number, y: number) => boolean,
): void {
  const { spot } = out;
  /** How far in from a border with earth a point lies, as a share of `fray`; 1 without `paved`. */
  const whole = (x: number, y: number): number => {
    if (!paved) return 1;
    let least: number = PAVING.fray;
    for (let a = 0; a < outline.length; a += 2) {
      const b = (a + 2) % outline.length;
      const [ax, ay, bx, by] = [outline[a]!, outline[a + 1]!, outline[b]!, outline[b + 1]!];
      const { d, t } = segDist(x, y, ax, ay, bx, by);
      if (d >= least) continue;
      const l = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2) || 1;
      // Outside lies to the right of a counterclockwise outline.
      const px = ax + (bx - ax) * t + ((by - ay) / l) * 0.7;
      const py = ay + (by - ay) * t - ((bx - ax) / l) * 0.7;
      if (!paved(px, py)) least = d;
    }
    return least / PAVING.fray;
  };
  const T = PAVING.tile;
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  outline.forEach((v, i) => {
    lo[i % 2] = Math.min(lo[i % 2]!, v);
    hi[i % 2] = Math.max(hi[i % 2]!, v);
  });
  const height = (x: number, y: number) => ground(x, y) ?? z;
  // Tiles count from the plan's origin, so neighboring cells' tiles meet.
  const i0 = Math.max(Math.floor(lo[0]! / T), Math.ceil((spot.x - spot.half) / T - 0.5));
  const j0 = Math.max(Math.floor(lo[1]! / T), Math.ceil((spot.y - spot.half) / T - 0.5));
  for (let i = i0; i * T < hi[0]!; i++)
    for (let j = j0; j * T < hi[1]!; j++) {
      const x = i * T;
      const y = j * T;
      if (!inside(spot, x + T / 2, y + T / 2)) continue;
      const corners = [x, y, x + T, y, x + T, y + T, x, y + T];
      const full = [0, 1, 2, 3].every((k) =>
        pointInPoly(corners[k * 2]!, corners[k * 2 + 1]!, outline),
      );
      const piece = full ? corners : clipToTile(outline, x, y, T);
      if (piece.length < 6) continue;
      const first: number[] = [];
      for (let k = 0; k < piece.length; k += 2) {
        const px = piece[k]!;
        const py = piece[k + 1]!;
        first.push(
          out.vertex(
            out.at(px, py, height(px, py) + PAVING.lift + 0.012),
            groundNormal(height, px, py),
            px - tileOf(x),
            py - tileOf(y),
            slot,
            full ? 1 : 0.92,
            whole(px, py),
          ),
        );
      }
      for (let k = 1; k + 1 < first.length; k++) out.triangle(first[0]!, first[k]!, first[k + 1]!);
    }
}

/** The whole `UV_TILE`s under a coordinate (m). */
const tileOf = (v: number) => Math.floor(v / UV_TILE) * UV_TILE;

/** An outline cut to one tile. */
function clipToTile(outline: number[], x: number, y: number, T: number): number[] {
  let p = outline;
  for (const [ox, oy, nx, ny] of [
    [x, y, 1, 0],
    [x, y, 0, 1],
    [x + T, y + T, -1, 0],
    [x + T, y + T, 0, -1],
  ] as const) {
    p = clipHalfPlane(p, [], ox, oy, nx, ny, 0).poly;
    if (p.length < 6) return [];
  }
  return p;
}

/** Tuning (m) of steps and dry-stone walls. */
export const MASONRY = {
  cheek: 0.6,
  /** A wall's thickness, how deep it stands, and how far it leans into the hill per meter up. */
  thick: 0.45,
  footing: 0.5,
  batter: 0.07,
  coping: 0.14,
  overhang: 0.05,
  bay: 1.6,
} as const;

/** A flight of stone steps, if its middle lies in the cell. */
export function layStair(out: PlanMesh, f: StairFlight, slot = SLOT_INDEX.stone): void {
  if (!inside(out.spot, (f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2)) return;
  const dx = f.x1 - f.x0;
  const dy = f.y1 - f.y0;
  const L = Math.sqrt(dx * dx + dy * dy);
  if (L < 1e-3 || f.risers < 1) return;
  const ux = dx / L;
  const uy = dy / L;
  // The left hand going up, and points (s along, d to the left, z).
  const w = f.halfWidth;
  const at = (s: number, d: number, z: number) =>
    out.at(f.x0 + ux * s - uy * d, f.y0 + uy * s + ux * d, z);
  const rise = (f.z1 - f.z0) / f.risers;
  const tread = L / f.risers;
  for (let i = 0; i < f.risers; i++) {
    const s0 = i * tread;
    const s1 = s0 + tread;
    const z0 = f.z0 + i * rise;
    const z1 = z0 + rise;
    // Worn hollow in the middle by a finger's breadth at the most used steps.
    const low = z1 - 0.012;
    for (const [a, b] of [
      [w, 0],
      [0, -w],
    ] as const) {
      // The riser ends where its tread begins: over the hollow it would show from above.
      out.quad(
        at(s0, a, z0 - 0.02),
        at(s0, b, z0 - 0.02),
        at(s0, b, b === 0 ? low : z1),
        at(s0, a, a === 0 ? low : z1),
        [w - a, z0 - f.z0, w - b, z1 - f.z0],
        slot,
        [0.66, 0.9],
      );
      out.quad(
        at(s0, a, a === 0 ? low : z1),
        at(s0, b, b === 0 ? low : z1),
        at(s1, b, b === 0 ? low : z1),
        at(s1, a, a === 0 ? low : z1),
        [w - a, s0, w - b, s1],
        slot,
        [1.04, 0.84],
      );
    }
    const base = Math.min(z0, z1) - MASONRY.cheek;
    out.quad(
      at(s1, w, base),
      at(s0, w, base),
      at(s0, w, z1),
      at(s1, w, z1),
      [s1, base - f.z0, s0, z1 - f.z0],
      slot,
      [0.7, 0.95],
    );
    out.quad(
      at(s0, -w, base),
      at(s1, -w, base),
      at(s1, -w, z1),
      at(s0, -w, z1),
      [s0, base - f.z0, s1, z1 - f.z0],
      slot,
      [0.7, 0.95],
    );
  }
}

/**
 * The bays of a dry-stone retaining wall that lie in the cell: its face at the line, leaning
 * into the hill, a coping over it and its back in the ground, the top a little uneven.
 */
export function layRetaining(
  out: PlanMesh,
  run: RetainingRun,
  key: number,
  slot = SLOT_INDEX.stone,
): void {
  const { points: P, top, foot } = run;
  const M = MASONRY;
  const count = P.length / 2;
  let from = 0;
  for (let s = 0; s + 1 < count; s++) {
    const ax = P[s * 2]!;
    const ay = P[s * 2 + 1]!;
    const dx = P[s * 2 + 2]! - ax;
    const dy = P[s * 2 + 3]! - ay;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length < 1e-3) continue;
    const side0 = bisector(P, s, count);
    const side1 = bisector(P, s + 1, count);
    const bays = Math.max(1, Math.round(length / M.bay));
    // Joints are the run's own, so that neighboring bays and cells meet.
    const joint = (k: number) => {
      const t = k / bays;
      const end = k === 0 ? s : k === bays ? s + 1 : -1;
      const h = end >= 0 ? hash01(key, end, 7) : hash01(key, s, k, 11);
      const f = foot[s]! + (foot[s + 1]! - foot[s]!) * t - M.footing;
      const z = top[s]! + (top[s + 1]! - top[s]!) * t + 0.06 + (h - 0.5) * 0.07;
      const lx = -(side0[0] + (side1[0] - side0[0]) * t);
      const ly = -(side0[1] + (side1[1] - side0[1]) * t);
      const lean = Math.max(0, z - f) * M.batter;
      const at = (d: number, h2: number) => out.at(ax + dx * t + lx * d, ay + dy * t + ly * d, h2);
      return { t, f, z, lean, at };
    };
    for (let k = 0; k < bays; k++) {
      const m = (k + 0.5) / bays;
      if (!inside(out.spot, ax + dx * m, ay + dy * m)) continue;
      const a = joint(k);
      const b = joint(k + 1);
      const u0 = from + length * a.t;
      const u1 = from + length * b.t;
      const uv = (h0: number, h1: number) => [u0, h0, u1, h1] as const;
      const value = 0.94 + hash01(key, s, k, 3) * 0.12;
      const face = [0.72 * value, value] as const;
      const ca = a.z - M.coping;
      const cb = b.z - M.coping;
      // Uphill lies left of the line; `at` counts left, and the face looks right.
      out.quad(
        b.at(0, b.f),
        a.at(0, a.f),
        a.at(a.lean, ca),
        b.at(b.lean, cb),
        uv(0, ca - a.f),
        slot,
        face,
      );
      // The coping: its lip, face and top.
      const oa = a.lean - M.overhang;
      const ob = b.lean - M.overhang;
      const lid = value * 1.06;
      out.quad(
        b.at(b.lean, cb),
        a.at(a.lean, ca),
        a.at(oa, ca),
        b.at(ob, cb),
        uv(0, 0.05),
        slot,
        [0.5, 0.5],
      );
      out.quad(
        b.at(ob, cb),
        a.at(oa, ca),
        a.at(oa, a.z),
        b.at(ob, b.z),
        uv(0.3, 0.3 + M.coping),
        slot,
        [lid * 0.92, lid],
      );
      const back = M.thick;
      out.quad(
        b.at(ob, b.z),
        a.at(oa, a.z),
        a.at(a.lean + back, a.z),
        b.at(b.lean + back, b.z),
        uv(0.5, 0.5 + back),
        slot,
        [lid, lid],
      );
      out.quad(
        b.at(b.lean + back, b.z),
        a.at(a.lean + back, a.z),
        a.at(a.lean + back, a.z - 0.4),
        b.at(b.lean + back, b.z - 0.4),
        uv(1, 1.4),
        slot,
        [lid, 0.7],
      );
      // Its ends, where the run ends.
      if (s === 0 && k === 0) end(a, true);
      if (s + 2 === count && k === bays - 1) end(b, false);
    }
    from = (from + length) % UV_TILE;
    function end(j: ReturnType<typeof joint>, first: boolean): void {
      const p = [
        j.at(0, j.f),
        j.at(j.lean + M.thick, j.f),
        j.at(j.lean + M.thick, j.z),
        j.at(j.lean, j.z),
      ] as const;
      const uv = [0, 0, M.thick, j.z - j.f] as const;
      if (first) out.quad(p[0], p[1], p[2], p[3], uv, slot, [0.7, 1]);
      else out.quad(p[1], p[0], p[3], p[2], uv, slot, [0.7, 1]);
    }
  }
}
