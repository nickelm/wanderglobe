/**
 * The wall kit's paint (WP-2.64c): the textures of the fields' walls, hedges, gates and stiles,
 * computed in the kit's fragment shader from coordinates along each boundary line, so a pattern
 * runs on unbroken from one 3 m piece to the next and never stretches with the shear on a slope.
 *
 * - **Dry stone** (`dryStone`): coursed stones laid without mortar, at `u` m along the line and
 *   `v` m up from its foot. The courses (`STONE.course`) wander up and down along the wall and
 *   vary in height; each course has its own stone length, each stone its own size, tone and a
 *   faint warm or cool cast, rounded corners and a crown lighter than its edges, and the voids
 *   between the stones are dark. Above `copeY` the cope: upright stones set on edge in a row,
 *   leaning this way and that. Every edge is soft (a smoothstep at least `STONE.soft` m wide),
 *   and the pattern fades to its mean tone as a pixel grows past the joints and then the stones
 *   (`fp`, m per pixel), so a far wall does not shimmer. The tone has a mean of 1: it multiplies
 *   the part's own color, which is what a far wall shows.
 * - **Turf** (`turf`): a hedge bank's grass, fine blades up the bank and soft clumps.
 * - **Wood grain** (`woodGrain`): long streaks along a member, each member its own shade.
 *
 * The hashes are `canopyNode.ts`'s integer hash; every edge is a smoothstep (Niklas's "smooth and
 * organic", 2026-12-19). Inlined: call them inside a `Fn`.
 */
import type { Node } from 'three/webgpu';
import {
  abs,
  float,
  floor,
  int,
  ivec3,
  length,
  max,
  min,
  mix,
  select,
  smoothstep,
  uint,
  vec2,
  vec3,
} from 'three/tsl';
import { cellHashNode, hashBitsNode } from '../../common/canopyNode';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type U = Node<'uint'>;
type I3 = Node<'ivec3'>;

const SEED = uint(0x5ca1ab1e) as U;

/** The dry stone's look (m and tone shares). */
export const STONE = {
  /** A course's height, and how far courses wander (m) at two lengths along the wall. */
  course: 0.14,
  wave: [0.05, 0.022] as const,
  /** A course's height varies by this (m) up the wall. */
  rise: 0.05,
  /** A course's stones are this long (m), from its hash. */
  length: [0.16, 0.56] as const,
  /** The void between two stones (m), and the least soft edge (m). */
  gap: 0.008,
  soft: 0.006,
  /** A stone's corners' radius, a share of its half size. */
  round: 0.6,
  /** The voids' tone, the stones' spread of tone and warmth. */
  void: 0.3,
  spread: 0.34,
  warm: 0.14,
  /** The cope's upright stones (m wide). */
  cope: 0.12,
  /** The pattern's mean tone, divided out so the paint has a mean of 1. */
  mean: 0.74,
  /** How far a stone's edge leans the normal out (0 none). */
  lean: 0.6,
} as const;

/** 1D value noise in [−1, 1] at `x` (lattice units), salted. Inlined: call it inside a `Fn`. */
export function lineNoise(x: F, salt: number): F {
  const i = floor(x);
  const f = x.sub(i);
  const t = f.mul(f).mul(f.mul(-2).add(3));
  const at = (k: number) =>
    hashBitsNode(cellHashNode(ivec3(int(i.add(k)), int(salt), int(0)) as I3, SEED), 0);
  return mix(at(0), at(1), t).mul(2).sub(1) as F;
}

const hash = (a: F, b: F | number, c: number): U =>
  cellHashNode(ivec3(int(a), typeof b === 'number' ? int(b) : int(b), int(c)) as I3, SEED);

/** What the dry stone gives a pixel: a tone (mean 1) and a lean of the normal along (u, v). */
export interface StoneTone {
  tone: V3;
  lean: V2;
}

/**
 * Dry stone at `u` m along the wall and `v` m up it, the cope from `copeY` m, at `fp` m per
 * pixel (see the header).
 */
export function dryStone(u: F, v: F, fp: F, copeY: F): StoneTone {
  const L = STONE;
  const w = max(float(L.soft), fp.mul(1.2));
  // The courses: wavy along the wall, uneven up it.
  const vw0 = v
    .add(lineNoise(u.div(1.1), 11).mul(L.wave[0]))
    .add(lineNoise(u.div(0.43), 12).mul(L.wave[1]));
  const vw = vw0.add(lineNoise(vw0.div(0.31), 14).mul(L.rise));
  const rowF = vw.div(L.course);
  const row = floor(rowF);
  const fy = rowF.sub(row);
  const hr = hash(row, 3, 0);
  const len = mix(float(L.length[0]), float(L.length[1]), hashBitsNode(hr, 0));
  const slant = hashBitsNode(hr, 20).sub(0.5).mul(0.3);
  const uw = u
    .div(len)
    .add(hashBitsNode(hr, 10).mul(7))
    .add(fy.sub(0.5).mul(slant))
    .add(lineNoise(u.div(0.7).add(row.mul(3.1)), 13).mul(0.18));
  const col = floor(uw);
  const fx = uw.sub(col);
  const hs = hash(col, row, 5);
  const share = mix(float(0.8), float(1), hashBitsNode(hs, 0));
  const yOff = hashBitsNode(hs, 10).sub(0.5).mul(float(1).sub(share));
  // Each stone is its own length within its slot, set off center: the voids vary.
  const shareX = mix(float(0.9), float(1), hashBitsNode(hs, 15));
  const xOff = hashBitsNode(hs, 25).sub(0.5).mul(float(1).sub(shareX));
  const px = fx.sub(0.5).sub(xOff).mul(len);
  const py = fy.sub(0.5).sub(yOff).mul(L.course);
  const hx = len.mul(shareX.mul(0.5)).sub(L.gap);
  const hy = share.mul(L.course * 0.5).sub(L.gap);
  const r = min(hx, hy).mul(L.round);
  const qx = abs(px).sub(hx.sub(r));
  const qy = abs(py).sub(hy.sub(r));
  const d = length(vec2(max(qx, 0), max(qy, 0)))
    .add(min(max(qx, qy), 0))
    .sub(r);
  const inside = smoothstep(w, w.negate(), d);
  const crown = smoothstep(float(0), r.mul(-0.9), d);
  const grain = lineNoise(u.mul(11).add(row.mul(5.3)), 21)
    .mul(0.05)
    .add(lineNoise(v.mul(13).add(col.mul(2.7)), 22).mul(0.04));
  const value = float(1)
    .add(hashBitsNode(hs, 20).sub(0.5).mul(L.spread))
    .add(grain)
    .mul(crown.mul(0.18).add(0.82));
  const warm = hashBitsNode(hs, 4).sub(0.5).mul(L.warm);
  const stone = vec3(value.mul(warm.add(1)), value, value.mul(float(1).sub(warm.mul(1.3))));
  const lean = vec2(px.div(max(hx, 1e-3)), py.div(max(hy, 1e-3)))
    .mul(float(1).sub(crown))
    .mul(inside);
  // The cope: upright stones on edge, leaning in waves along the wall.
  const cw = L.cope;
  const uc = u
    .div(cw)
    .add(lineNoise(u.mul(2.1), 17).mul(0.6))
    .add(
      v
        .sub(copeY)
        .mul(0.45)
        .mul(lineNoise(u.mul(1.9), 19)),
    );
  const cc = floor(uc);
  const fxc = uc.sub(cc);
  const hc = hash(cc, 9, 1);
  const pxc = fxc.sub(0.5).mul(cw);
  const edge = abs(pxc).sub(cw / 2 - L.gap * 0.8);
  const dc = max(edge, copeY.add(L.gap).sub(v));
  const insideC = smoothstep(w, w.negate(), dc);
  const crownC = smoothstep(float(0), float(-cw * 0.3), edge);
  const valueC = float(1)
    .add(hashBitsNode(hc, 20).sub(0.5).mul(0.3))
    .add(lineNoise(v.mul(9).add(cc.mul(1.7)), 23).mul(0.05))
    .mul(crownC.mul(0.14).add(0.86));
  const cope = vec3(valueC, valueC, valueC.mul(0.98));
  const leanC = vec2(
    pxc
      .div(cw / 2)
      .mul(float(1).sub(crownC))
      .mul(insideC),
    0,
  );
  const isCope = v.greaterThan(copeY);
  const detail = mix(
    vec3(L.void),
    select(isCope, cope, stone),
    select(isCope, insideC, inside),
  ) as V3;
  // The damp foot, a little darker.
  const foot = smoothstep(-0.05, 0.4, v).mul(0.2).add(0.8);
  // Faded with the pixel's size: the joints first, then the stones' own tones.
  const joints = smoothstep(L.course * 0.5, L.course * 0.2, fp);
  const tones = smoothstep(L.course * 1.2, L.course * 0.5, fp);
  const stoneMean = select(isCope, cope, stone);
  const near = mix(vec3(L.mean), stoneMean.mul(L.mean), tones);
  const tone = mix(near, detail, joints).mul(foot).div(L.mean) as V3;
  return {
    tone,
    lean: select(isCope, leanC, lean).mul(joints).mul(L.lean) as V2,
  };
}

/** A hedge bank's turf at `p` (m, the line's frame: along, up, across), at `fp` m per pixel. */
export function turf(p: V3, fp: F): F {
  // Blades: fine streaks up the bank; clumps: soft swells along it.
  const blades = lineNoise(p.x.mul(31).add(p.z.mul(23)), 31)
    .mul(0.6)
    .add(lineNoise(p.x.mul(53).sub(p.z.mul(41)).add(p.y.mul(4)), 32).mul(0.4));
  const fine = smoothstep(0.03, 0.008, fp);
  const clumps = lineNoise(p.x.mul(3.1).add(p.y.mul(1.3)), 33);
  return float(1).add(blades.mul(0.11).mul(fine)).add(clumps.mul(0.07)) as F;
}

/**
 * Wood grain at `along` m along a member and `across` m across it (its two other axes summed),
 * `member` its own seed (an integer as a float), at `fp` m per pixel: a tone round 1.
 */
export function woodGrain(along: F, across: F, member: F, fp: F): F {
  const shade = hashBitsNode(hash(member, 7, 3), 0)
    .sub(0.5)
    .mul(0.16);
  const streak = lineNoise(across.mul(70).add(lineNoise(along.mul(1.7), 41).mul(1.6)), 42)
    .mul(0.6)
    .add(lineNoise(across.mul(160).add(along.mul(0.9)), 43).mul(0.4));
  const fine = smoothstep(0.012, 0.003, fp);
  return float(1).add(shade).add(streak.mul(0.22).mul(fine)) as F;
}
