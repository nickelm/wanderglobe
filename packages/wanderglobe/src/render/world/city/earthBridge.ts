/**
 * An earthen settlement's own bridge as a mesh (WP-2.254, D-1440): a walk of trodden earth over
 * low arches, in the plaster and the brick of the houses (earthMaterial.ts).
 *
 * The bridge is one body, molded by hand: its sides run from the arch's lip to the rounded top of
 * a wall that rises a little over every pier and sinks between them; buttresses with blunt heads
 * stand against the piers, widest at the water; a round post closes each end of the wall. Plaster
 * has fallen from the bricks of the arches and of the piers' feet, spouts drain the deck, and what
 * the water reaches is dark. `openings` (bridges.ts) says where the arches are; the solids a body
 * meets come from the same.
 *
 * Coordinates are the bridge's own: x along it (m), y up, z to the right of who walks along it. A
 * long bridge comes in stretches of `UV_TILE`, which every layer of the surface divides, so that
 * their patterns meet.
 */
import {
  BRIDGE,
  deckHeight,
  lineOf,
  openings,
  pierHalf,
  buttressed,
} from '../../../world/settlements/grown/bridges';
import type { Opening, TownBridge } from '../../../world/settlements/grown/bridges';
import { RUN, WEAR } from '../../../world/settlements/grown/weathering';
import type { V3 } from '../../../world/settlements/grown/warp';
import type { PileLevel } from '../../../world/structures/piles';
import { hash01, UV_TILE } from '../../common/kit/cellMesh';
import type { TintedMesh } from '../../common/kit/cellMesh';
import { SLOT_INDEX } from '../../common/kit/kitGlb';

/** A stretch of a bridge, on a basis at (x, y) of the plan and the height `z`, turned by `angle`. */
export interface BridgeStretch {
  mesh: TintedMesh;
  x: number;
  y: number;
  z: number;
  angle: number;
}

/** Proportions of what is only drawn (m). */
const LOOK = {
  /** How far the wall's top sinks between two piers, and how its hand-made line strays. */
  sag: 0.13,
  stray: 0.035,
  /** How much the sides spread toward the water, a meter down. */
  batter: 0.07,
  /** A buttress: half length at its foot and head, how far it stands out there, its head's height. */
  foot: 0.72,
  head: 0.36,
  out: 0.62,
  outHead: 0.2,
  over: 0.2,
  /** The bare bricks round an arch. */
  ring: 0.34,
  /** A post at a wall's end: its radius and height. */
  post: 0.31,
  tall: 1.12,
  /** The deck's edges lie this much over its middle. */
  dish: 0.05,
} as const;

/** How finely each level is laid: m between stations, spans of an arch, across the deck, round. */
const FINE = [
  { step: 0.8, arch: 10, deck: 4, round: 6, rise: 6 },
  { step: 1.6, arch: 6, deck: 2, round: 4, rise: 3 },
  { step: 5, arch: 4, deck: 1, round: 2, rise: 2 },
] as const;

/** What a vertex is made of besides its place. */
interface Skin {
  shade?: number;
  over?: number;
  stain?: number;
  bare?: number;
  run?: readonly [number, number];
}
type Surface = (u: number, v: number) => V3;

const unit = (v: V3): V3 => {
  const l = Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2);
  return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0];
};

class Clay {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly c: number[] = [];
  readonly uv: number[] = [];
  readonly wear: number[] = [];
  readonly slot: number[] = [];
  readonly index: number[] = [];

  /** Leans `x` back by the stretch's own beginning. */
  constructor(private readonly from: number) {}

  /** A sheet over the parameters `us` by `vs`, its normals the surface's own, turned `out`. */
  sheet(
    us: readonly number[],
    vs: readonly number[],
    at: Surface,
    out: (p: V3) => V3,
    skin: (p: V3, n: V3, u: number, v: number) => Skin,
    slot = SLOT_INDEX.plaster,
  ): void {
    const base = this.slot.length;
    const e = 0.06;
    for (const u of us)
      for (const v of vs) {
        const p = at(u, v);
        const [a, b] = [at(u - e, v), at(u + e, v)];
        const [c, d] = [at(u, v - e), at(u, v + e)];
        const [px, py, pz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const [qx, qy, qz] = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
        const n: V3 = [py * qz - pz * qy, pz * qx - px * qz, px * qy - py * qx];
        const l = Math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2);
        const o = out(p);
        const turn = n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0 ? -1 : 1;
        const f = l > 1e-9 ? turn / l : 0;
        const m: V3 = f === 0 ? unit(o) : [n[0] * f, n[1] * f, n[2] * f];
        this.put(p, m, skin(p, m, u, v), slot);
      }
    const w = vs.length;
    for (let i = 0; i + 1 < us.length; i++)
      for (let j = 0; j + 1 < w; j++) {
        const k = base + i * w + j;
        this.face(k, k + w, k + w + 1);
        this.face(k, k + w + 1, k + 1);
      }
  }

  private put(p: V3, n: V3, s: Skin, slot: number): void {
    this.p.push(p[0] - this.from, p[1], p[2]);
    this.n.push(...n);
    const shade = s.shade ?? 1;
    this.c.push(shade, shade, shade);
    this.uv.push(p[0] - this.from, p[1]);
    this.slot.push(slot);
    const w = new Array<number>(WEAR.stride).fill(0);
    w[WEAR.runU] = s.run?.[0] ?? 0;
    w[WEAR.runV] = s.run?.[1] ?? RUN.none;
    w[WEAR.over] = s.over ?? 3;
    w[WEAR.stain] = s.stain ?? 0;
    w[WEAR.bare] = s.bare ?? 0;
    this.wear.push(...w);
  }

  /** A triangle, wound so that it faces the way its corners look. */
  private face(a: number, b: number, c: number): void {
    const { p, n } = this;
    const e = [0, 1, 2].map((k) => p[b * 3 + k]! - p[a * 3 + k]!);
    const f = [0, 1, 2].map((k) => p[c * 3 + k]! - p[a * 3 + k]!);
    const x = e[1]! * f[2]! - e[2]! * f[1]!;
    const y = e[2]! * f[0]! - e[0]! * f[2]!;
    const z = e[0]! * f[1]! - e[1]! * f[0]!;
    // An arch's foot and a wall's end draw together to nothing.
    if (x * x + y * y + z * z < 1e-10) return;
    const s = [a, b, c].reduce(
      (t, k) => t + x * n[k * 3]! + y * n[k * 3 + 1]! + z * n[k * 3 + 2]!,
      0,
    );
    this.index.push(a, s < 0 ? c : b, s < 0 ? b : c);
  }

  mesh(): TintedMesh {
    return {
      position: Float32Array.from(this.p),
      normal: Float32Array.from(this.n),
      color: Float32Array.from(this.c),
      uv: Float32Array.from(this.uv),
      wear: Float32Array.from(this.wear),
      slot: Uint8Array.from(this.slot),
      index: Uint32Array.from(this.index),
    };
  }
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const spread = (a: number, b: number, n: number): number[] =>
  Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

/** The stretches of an earthen bridge at a level of the pile works. */
export function* earthBridge(b: TownBridge, level: PileLevel): Generator<BridgeStretch> {
  const fine = FINE[level];
  const { length, dx, dy, angle } = lineOf(b);
  const { toe, dip } = BRIDGE;
  const hv = b.halfWidth;
  const [r0, r1] = b.rails;
  const arches = openings(b);
  const seed = hash01(Math.round(b.x0 * 8), Math.round(b.y0 * 8)) * 60;
  const z0 = b.z[0]!;

  const deck = (q: number): number => {
    if (q < 0) return deckHeight(b, 0) - z0 + (dip * q) / toe;
    if (q > length) return deckHeight(b, length) - z0 - (dip * (q - length)) / toe;
    return deckHeight(b, q) - z0;
  };
  const wet = b.water - z0;
  /** The foot of the sides, under the ground or the bed. */
  const footAt = (q: number): number => {
    const rows = b.bents;
    const k = rows.findIndex((r) => r.at >= q);
    if (k <= 0) return Math.min(rows.at(k)!.foot - z0, deck(q) - 1.2);
    const [s, t] = [rows[k - 1]!, rows[k]!];
    return s.foot + ((t.foot - s.foot) * (q - s.at)) / (t.at - s.at) - z0;
  };
  /** 1 over a pier, 0 midway between two. */
  const nearPier = (q: number): number => {
    const o = arches.find((a) => q > a.from && q < a.to);
    return o ? Math.abs((2 * (q - o.from)) / (o.to - o.from) - 1) ** 1.6 : 1;
  };
  const stray = (q: number): number =>
    LOOK.stray * (Math.sin(1.9 * q + seed) + 0.7 * Math.sin(4.3 * q + 2 * seed));
  /** The wall over the deck: nothing before its ends, a wave from pier to pier. */
  const wall = (q: number): number => {
    const ends = smooth(r0 - 0.25, r0 + 0.1, q) * smooth(r1 + 0.25, r1 - 0.1, q);
    return ends * (BRIDGE.wall + 0.06 - LOOK.sag * (1 - nearPier(q)) + stray(q));
  };
  /** How far the side stands from the middle, `down` m under the deck. */
  const sideAt = (q: number, down: number): number =>
    hv - 0.02 + LOOK.batter * Math.max(0, down) + 0.5 * stray(q + 3 * down);
  const dampen = (y: number): number => 1 - 0.42 * smooth(wet + 0.5, wet + 0.05, y);
  const worn = (y: number): number => 0.1 + 0.32 * smooth(wet + 1, wet + 0.1, y);
  const skinOf = (p: V3): Skin => ({
    shade: dampen(p[1]),
    // No dust gathers over water: what splashes there is damp.
    over: Math.max(0.55, p[1] - wet + 0.55),
    bare: worn(p[1]),
  });

  // Stations along it: evenly, and at each arch's own.
  const cuts: number[] = [-toe, 0, r0 - 0.25, r0 + 0.1, r1 - 0.1, r1 + 0.25, length, length + toe];
  for (const o of arches) {
    const mid = (o.from + o.to) / 2;
    const half = (o.to - o.from) / 2;
    // Closer together where the arch falls steeply.
    for (let k = 0; k <= fine.arch; k++)
      cuts.push(mid - half * Math.cos((Math.PI * k) / fine.arch));
    cuts.push(o.from - 0.01, o.to + 0.01);
  }
  const last = Math.max(1, Math.ceil((length - UV_TILE / 2) / UV_TILE) + 1);
  for (let k = 0; k < last; k++) cuts.push((k + 0.5) * UV_TILE);
  const sorted = cuts.filter((q) => q >= -toe && q <= length + toe).sort((p, q) => p - q);
  const stations: number[] = [];
  for (const q of sorted) {
    const was = stations.at(-1);
    if (was !== undefined && q - was < 1e-6) continue;
    const n = was === undefined ? 1 : Math.ceil((q - was) / fine.step - 0.01);
    for (let k = 1; k < n; k++) stations.push(was! + ((q - was!) * k) / n);
    stations.push(q);
  }

  for (let part = 0; part < last; part++) {
    const lo = part === 0 ? -Infinity : (part - 0.5) * UV_TILE;
    const hi = part === last - 1 ? Infinity : (part + 0.5) * UV_TILE;
    const own = stations.filter((q) => q >= lo - 1e-6 && q <= hi + 1e-6);
    if (own.length < 2) continue;
    const mine = (q: number): boolean => q >= lo && q < hi;
    const clay = new Clay(part * UV_TILE);

    // The deck, trodden hollow.
    clay.sheet(
      own,
      spread(-1, 1, fine.deck),
      (q, v) => [q, deck(q) + LOOK.dish * (v * v - 0.4), v * (hv - 0.1)],
      () => [0, 1, 0],
      (_p, _n, _q, v) => ({ stain: -0.75 * (1 - Math.abs(v)), shade: 1.02 - 0.08 * v * v }),
      SLOT_INDEX.earth,
    );

    for (const side of [-1, 1]) {
      // From the deck up the wall, over its round top and down to the arch's lip or the ground.
      const thick = BRIDGE.thick;
      const top = level === 0 ? [0, 0.2, 0.5, 0.8, 1] : level === 1 ? [0, 0.5, 1] : [0, 1];
      const upTo = top.length;
      const downTo = level === 2 ? 1 : 3;
      const lip = (q: number): number => {
        const o = arches.find((a) => q >= a.from && q <= a.to);
        return o ? soffit(o, q) - z0 : footAt(q);
      };
      const profile = (q: number, j: number): V3 => {
        const h = wall(q);
        if (j < 1) {
          const z = hv - thick - 0.05 + 0.04 * j;
          return [q, deck(q) - 0.02 + Math.max(0, h - 0.13) * j, side * z];
        }
        if (j <= upTo) {
          const t = top[Math.min(upTo - 1, Math.floor(j - 1))]!;
          const s = top[Math.min(upTo - 1, Math.ceil(j - 1))]!;
          const f = t + (s - t) * (j - 1 - Math.floor(j - 1));
          const round = Math.sqrt(Math.max(0, 1 - (2 * f - 1) ** 2));
          const inner = hv - thick - 0.01;
          return [
            q,
            deck(q) + Math.max(0, h - 0.13) + Math.min(0.13, h) * round,
            side * (inner + (sideAt(q, -h) - inner) * f),
          ];
        }
        // Under the wall's top: the deck's height, the ring round the arch, its lip.
        const low = lip(q);
        const over = deck(q);
        const ring = Math.min(over - 0.12, low + LOOK.ring);
        const marks =
          downTo === 1
            ? [over + Math.max(0, h - 0.13), low]
            : [over + Math.max(0, h - 0.13), over - 0.1, ring, low];
        const f = Math.min(downTo, j - upTo);
        const k = Math.min(downTo - 1, Math.floor(f));
        const y = marks[k]! + (marks[k + 1]! - marks[k]!) * (f - k);
        return [q, y, side * sideAt(q, over - y)];
      };
      clay.sheet(
        own,
        Array.from({ length: upTo + downTo + 1 }, (_, j) => j),
        profile,
        (p) => {
          const outward = Math.abs(p[2]) > hv - thick / 2 ? 1 : -1;
          return [0, 0.3, side * outward];
        },
        (p, _n, q, j) => {
          const s = skinOf(p);
          const arch = arches.find((a) => q >= a.from && q <= a.to);
          if (arch && downTo === 3 && j >= upTo + 2) s.bare = 0.62;
          if (j <= upTo) return { ...s, over: 3, stain: j >= 1 ? -0.55 : 0, bare: 0.08 };
          // Rain from the spouts, at the middle of each arch.
          const mid = arch && (arch.from + arch.to) / 2;
          if (mid !== undefined) s.run = [q - mid, deck(mid) - 0.12 - p[1]];
          return s;
        },
      );

      // Buttresses against the piers.
      for (const [k, row] of b.bents.entries()) {
        if (!mine(row.at) || !buttressed(b, k)) continue;
        const foot = row.foot - z0;
        const crown = deck(row.at) + wall(row.at) + LOOK.over;
        const tall = crown - foot;
        const broad = (pierHalf(b, k) / BRIDGE.pier) * (1 + 0.08 * Math.sin(5 * row.at + seed));
        // Where its head begins to round, as a share of its height.
        const neck = 1 - 0.34 / tall;
        /** A height's share of it, and how far round: −1 to 1 before the wall, 1 to 3 behind it. */
        const buttress: Surface = (t, v) => {
          const y = foot + tall * t;
          const shrink = Math.sqrt(Math.max(0, 1 - Math.max(0, (t - neck) / (1 - neck)) ** 2));
          // Widest at the water, whatever lies under it.
          const f = Math.max(0, Math.min(1, (y - wet) / Math.max(0.5, crown - wet)));
          const half = (LOOK.foot + (LOOK.head - LOOK.foot) * f) * broad * shrink;
          const out = (LOOK.out + (LOOK.outHead - LOOK.out) * f ** 0.8) * shrink;
          const a = (Math.PI / 2) * v;
          const inner = sideAt(row.at, deck(row.at) - y) - 0.18;
          const c = Math.cos(a);
          const r = c < 0 ? -0.2 * shrink * Math.sqrt(-c) : (0.18 * shrink + out) * Math.sqrt(c);
          return [row.at + half * Math.sin(a), y, side * (inner + r)];
        };
        const outward = (p: V3): V3 => [p[0] - row.at, 0.2, p[2] - side * (hv - 0.2)];
        const headed = (p: V3, _n: V3, t: number): Skin => ({
          ...skinOf(p),
          stain: t > neck ? -0.6 : 0,
        });
        const head = [neck, ...spread(neck, 1, level === 0 ? 4 : 2).slice(1, -1), 0.985, 1];
        clay.sheet(
          [...spread(0, neck, fine.rise).slice(0, -1), ...head],
          spread(-1, 1, fine.round),
          buttress,
          (p) => [p[0] - row.at, 0.2, side * 0.6],
          headed,
        );
        // Its head stands clear of the wall and is round behind as well.
        if (level < 2)
          clay.sheet(
            [Math.max(0, 1 - 0.45 / tall), ...head],
            spread(1, 3, fine.round),
            buttress,
            outward,
            headed,
          );
      }

      // A round post at each end of the wall.
      for (const q of [r0, r1]) {
        if (!mine(q)) continue;
        const foot = Math.min(deck(q) - 0.7, deck(q) - 0.3);
        const tall = LOOK.tall + deck(q) - foot;
        const middle = side * (hv - thick / 2);
        clay.sheet(
          [...spread(0, 0.8, Math.max(1, fine.rise - 3)), 0.93, 1],
          spread(0, 1, 2 * fine.round),
          (t, v) => {
            const f = Math.max(0, (t - 0.8) / 0.2);
            const r = LOOK.post * (1.14 - 0.24 * t) * Math.sqrt(Math.max(0, 1 - f * f));
            const a = 2 * Math.PI * v;
            return [q + r * Math.cos(a), foot + tall * t, middle + r * Math.sin(a)];
          },
          (p) => [p[0] - q, 0.25, p[2] - middle],
          (p, _n, t) => ({
            over: Math.max(0, p[1] - deck(q) + 0.12),
            stain: t > 0.75 ? -0.7 : 0.45 * smooth(0.75, 0.5, t),
            bare: 0.12,
          }),
        );
      }
    }

    // Under the arches: up one pier's side, over and down the next one's.
    for (const o of arches) {
      if (!mine((o.from + o.to) / 2)) continue;
      const mid = (o.from + o.to) / 2;
      const half = (o.to - o.from) / 2;
      const foot = Math.min(footAt(o.from), footAt(o.to));
      const path = (t: number): [number, number] => {
        if (t < 0) return [o.from, foot + (o.spring - z0 - foot) * (1 + t)];
        if (t > 1) return [o.to, foot + (o.spring - z0 - foot) * (2 - t)];
        const q = mid - half * Math.cos(Math.PI * t);
        return [q, soffit(o, q) - z0];
      };
      clay.sheet(
        [-1, ...spread(0, 1, fine.arch), 2],
        [-1, 0, 1],
        (t, v) => {
          const [q, y] = path(Math.max(-1, Math.min(2, t)));
          return [q, y, v * sideAt(q, deck(q) - y)];
        },
        (p) => [mid - p[0], -Math.max(0, p[1] - (o.spring - z0)) * 1.5, 0],
        (p, _n, _t, v) => ({
          ...skinOf(p),
          shade: dampen(p[1]) * (v === 0 ? 0.55 : 0.78),
          bare: 0.5,
        }),
      );
      // A hollowed log through the wall drains the deck.
      if (level === 0)
        for (const side of [-1, 1]) {
          const y = deck(mid) - 0.06;
          const [near, far] = [hv - 0.1, sideAt(mid, 0) + 0.34];
          clay.sheet(
            spread(0, 1, 4),
            [0, 1],
            (t, v) => {
              const a = Math.PI * (1 + t);
              return [
                mid + 0.09 * Math.cos(a),
                y + 0.09 * Math.sin(a) - 0.04 * v,
                side * (near + (far - near) * v),
              ];
            },
            (p) => [p[0] - mid, p[1] - y - 0.02, 0],
            () => ({ shade: 0.9, over: 3 }),
            SLOT_INDEX.post,
          );
        }
    }

    const q = part * UV_TILE;
    yield { mesh: clay.mesh(), x: b.x0 + dx * q, y: b.y0 + dy * q, z: z0, angle };
  }
}

/** The underside of an arch `q` m along its bridge, as a height over the sphere. */
const soffit = (o: Opening, q: number): number => {
  const t = (2 * (q - o.from)) / (o.to - o.from) - 1;
  return o.spring + o.rise * Math.sqrt(Math.max(0, 1 - t * t));
};
