/**
 * The dust drifts of an earthen settlement as geometry (WP-2.210): low wedges against the walls,
 * highest in corners, running out to nothing at their free ends and on the ground. They are
 * written into the cells of the house they lie against, near and at middle distance, and take the
 * ground's own tone from the material (earthMaterial.ts), which draws them as trodden earth.
 */
import type { GroundHeight } from '../../common/kit/paving';
import { hash01 } from '../../common/kit/cellMesh';
import type { TintedMesh } from '../../common/kit/cellMesh';
import { SLOT_INDEX } from '../../common/kit/kitGlb';
import { DRIFT_FIELDS, DRIFT_OPEN } from '../../../world/settlements/grown/dressing';
import type { House } from '../../../world/settlements/grown/types';
import { RUN, WEAR } from '../../../world/settlements/grown/weathering';

/** Across a drift: share of its reach, and of its height over the ground. */
const PROFILE = [
  [-0.16, 1.04],
  [0.06, 1],
  [0.2, 0.86],
  [0.38, 0.55],
  [0.62, 0.22],
  [0.82, 0.06],
  [1, 0],
] as const;
/** Along it, a row every so far (m), by level: near, middle. */
const STEP = [0.22, 0.8] as const;
/** Its hollows and swells: a pitch along it (m), and how much they change its height and reach. */
const SWELL = { pitch: 0.62, high: 0.5, wide: 0.45, across: 0.16 } as const;
/** Its rim lies this far under the ground, so that no gap shows (m). */
const RIM = 0.035;

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Smooth noise 0..1 along a drift, `t` in pitches; the same at both levels. */
const swell = (key: number, t: number, salt: number) => {
  const i = Math.floor(t);
  const a = hash01(key, i, salt);
  return a + (hash01(key, i + 1, salt) - a) * smooth(t - i);
};

/** Indices of a plan's drifts by house. */
export function driftsByHouse(drifts: Float32Array): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (let o = 0; o + DRIFT_FIELDS <= drifts.length; o += DRIFT_FIELDS) {
    const list = out.get(drifts[o]!);
    if (list) list.push(o);
    else out.set(drifts[o]!, [o]);
  }
  return out;
}

/** The drifts at `offsets`, in their house's build frame. */
export function driftMesh(
  drifts: Float32Array,
  offsets: readonly number[],
  house: House,
  ground: GroundHeight,
  level: 0 | 1,
): TintedMesh {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const c = Math.cos(house.angle);
  const s = Math.sin(house.angle);
  const across = PROFILE.length;
  for (const o of offsets) {
    const [, x0, y0, x1, y1, reach, high, h0, h1, floor, hash] = drifts.subarray(
      o,
      o + DRIFT_FIELDS,
    ) as unknown as number[] as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const length = Math.hypot(x1 - x0, y1 - y0);
    const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
    const [ox, oy] = [uy, -ux];
    const rows = Math.max(2, Math.round(length / STEP[level]));
    const key = Math.floor(hash * 65535);
    const base = position.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const rise = Math.max(
        high * smooth(Math.min(t, 1 - t) * 3.2),
        h0 * smooth(1 - t * 1.6),
        h1 * smooth(1 - (1 - t) * 1.6),
      );
      const share = rise / Math.max(high, h0, h1);
      const along = (length * t) / SWELL.pitch;
      const rough = 1 + SWELL.high * (swell(key, along, 1) - 0.4);
      const ragged = 1 + SWELL.wide * (swell(key, along * 1.3, 7) - 0.5);
      const wide = reach * (0.35 + 0.65 * Math.sqrt(share)) * ragged;
      for (const [k, [a, b0]] of PROFILE.entries()) {
        // Small swells between the wall and the rim.
        const own = (swell(key, along * 2, 11 + k) - 0.5) * SWELL.across;
        const b = b0 > 0.03 && b0 < 1 ? b0 + own * Math.min(1, b0 * 2.5) : b0;
        const px = x0 + ux * length * t + ox * wide * a;
        const py = y0 + uy * length * t + oy * wide * a;
        const lies = floor === DRIFT_OPEN || floor < DRIFT_OPEN / 2 ? null : floor;
        const z = lies ?? ground(px, py) ?? house.lowZ;
        const [dx, dy] = [px - house.x, py - house.y];
        position.push(
          c * dx + s * dy,
          z - house.floorZ + rise * rough * b - (1 - Math.min(1, b + share * 0.4)) * RIM,
          s * dx - c * dy,
        );
        uv.push(length * t, a * wide);
        normal.push(0, 0, 0);
      }
    }
    for (let i = 0; i < rows; i++)
      for (let k = 0; k + 1 < across; k++) {
        const q = base + i * across + k;
        for (const [a, b, d] of [
          [q, q + 1, q + across + 1],
          [q, q + across + 1, q + across],
        ] as const) {
          index.push(a, b, d);
          const P = (v: number, e: number) => position[v * 3 + e]!;
          const [e1, e2] = [
            [0, 1, 2].map((e) => P(b, e) - P(a, e)),
            [0, 1, 2].map((e) => P(d, e) - P(a, e)),
          ] as [number[], number[]];
          const n = [
            e1[1]! * e2[2]! - e1[2]! * e2[1]!,
            e1[2]! * e2[0]! - e1[0]! * e2[2]!,
            e1[0]! * e2[1]! - e1[1]! * e2[0]!,
          ];
          for (const v of [a, b, d]) for (let e = 0; e < 3; e++) normal[v * 3 + e]! += n[e]!;
        }
      }
  }
  const n = position.length / 3;
  // Smooth, and leaning to the vertical at the rim, where it runs into the ground.
  for (let v = 0; v < n; v++) {
    const l = Math.hypot(normal[v * 3]!, normal[v * 3 + 1]!, normal[v * 3 + 2]!) || 1;
    const flat = PROFILE[v % across]![0] >= 1 ? 1 : 0.25;
    const w = [normal[v * 3]! / l, normal[v * 3 + 1]! / l, normal[v * 3 + 2]! / l];
    w[0]! *= 1 - flat;
    w[1] = w[1]! * (1 - flat) + flat;
    w[2]! *= 1 - flat;
    const m = Math.hypot(w[0]!, w[1]!, w[2]!);
    for (let e = 0; e < 3; e++) normal[v * 3 + e] = w[e]! / m;
  }
  const wear = new Float32Array(n * WEAR.stride);
  for (let v = 0; v < n; v++) wear[v * WEAR.stride + WEAR.runV] = RUN.none;
  return {
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    color: new Float32Array(n * 3).fill(1),
    uv: Float32Array.from(uv),
    slot: new Uint8Array(n).fill(SLOT_INDEX.earth),
    index: Uint32Array.from(index),
    wear,
  };
}
